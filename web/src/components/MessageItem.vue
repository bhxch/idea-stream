<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { Idea, SearchMatch } from '../api/types';
import { formatRelativeTime } from '../lib/format';
import { flattenLines, highlightLines, tagHitFlags } from '../lib/highlight';
import type { SaveOptions, SaveOutcome } from '../lib/save';
import { firstLine } from '../lib/text';
import { useLongPress } from '../composables/useLongPress';
import IdeaActionSheet from './IdeaActionSheet.vue';
import TagEditor from './TagEditor.vue';
import { showToast } from './ToastHost.vue';

const props = defineProps<{
  /** 这一条想法。 */
  idea: Idea;
  /** 是否被多选勾中。 */
  selected: boolean;
  /**
   * 这一条是否有请求在飞（比如切换完成态、保存编辑）。
   *
   * 在飞时禁用按钮：连点两次会拿同一个旧状态去提交，等于没切换。
   */
  busy?: boolean;
  /**
   * 这一条要不要高亮（深链定位、合并结果定位）。
   *
   * 高亮由页面层控制时长：定位完 1.5 秒就把这个标志撤掉。
   */
  highlight?: boolean;
  /**
   * 这一条在当前流里的位置序号（1 = 最老的那条，屏幕最上面那个）。
   *
   * 编号是「位置」不是身份：往上翻加载更早的一批，已有条目的编号会 +P。
   */
  position: number;
  /** 标签补全：父组件提供（请求在页面层发，组件不碰网络）。 */
  suggest: (prefix: string) => string[];
  /**
   * 保存正文：resolve 出保存结果（见 {@link SaveOutcome}）。
   *
   * 用 prop 而不是 emit：编辑框要**等保存结果**才知道是退出编辑态还是留在里面，
   * emit 拿不到父组件处理器的返回值。失败时正文留在编辑框里 —— 用户刚敲的不能丢。
   *
   * 结果要能分出「被在飞保护挡下了」（`'busy'`）：这一版**没发出去**，
   * 调用方得知道要重新入队等在飞结束再补存 —— 混在「失败」里的话那次改动就静默丢了。
   */
  onSaveContent: (id: string, content: string) => Promise<SaveOutcome>;
  /**
   * 保存标签：resolve 出保存结果（三态，同上）。
   *
   * `options.silent`：失败时不弹错误提示（自动补存用 —— 用户只是打开编辑器看看，
   * 没改任何东西，不该看到「保存标签失败」）。
   */
  onSaveTags: (id: string, tags: string[], options?: SaveOptions) => Promise<SaveOutcome>;
}>();

const emit = defineEmits<{
  /** 勾选/取消勾选（多选批量操作用）。 */
  'toggle-select': [id: string];
  /** 切换完成态。 */
  'toggle-done': [id: string];
  /** 请求删除（已经二次确认过）。 */
  'delete': [id: string];
}>();

/** 是否在编辑正文。 */
const editing = ref(false);

/** 编辑中的正文草稿。 */
const draft = ref('');

/**
 * 正文的改动序号：每次改动 +1。
 *
 * 用来判断「攒着的那一版」是不是已经过时：用户连着改正文时，
 * 先发出去的那次保存可能回来得很晚 —— 那时用户又改了，
 * 回来的这一版就不该覆盖更新的那一版。
 */
let contentSeq = 0;

/**
 * 攒着的正文（在飞时被挡下的那一版，等在飞结束再存）。
 *
 * 同一条目上同时只允许一个写操作，所以「保存正文」有可能撞上别的操作
 * （比如用户点「标记完成」）。这时候不能直接把这次保存丢掉 ——
 * 用户点了别处就以为存好了，实际既没落库也没提示。
 *
 * 带上 `seq`：改动序号，用来判断回来的保存结果是不是已经过时
 * （用户又改过了的话，回来的是旧的一版，不能覆盖更新的那一版）。
 */
const pendingContent = ref<{ seq: number; content: string } | null>(null);

/**
 * 攒着的标签（被在飞保护挡下的那一版，等在飞结束再存）。
 *
 * 带上 `silent`：这次补存是「自动」的还是「用户主动」的 ——
 * 自动补存（捡回上次没存上的那版）失败时不弹提示，用户没改任何东西，
 * 不该看到「保存标签失败」。
 *
 * 带上 `seq`：改动序号，用来判断回来的保存结果是不是已经过时
 * （用户又改过了的话，回来的是旧的一版，不能覆盖新的）。
 */
const pendingTags = ref<{ seq: number; tags: string[]; silent: boolean } | null>(null);

/** 编辑框本身（进入编辑态后把焦点放进去）。 */
const editor = ref<HTMLTextAreaElement | null>(null);

/** 是否在编辑标签。 */
const tagEditing = ref(false);

/** 标签草稿：编辑器里正在显示的内容。 */
const tagDraft = ref<string[]>([]);

/**
 * 服务端当前值（本地记一份）。
 *
 * 不直接读 `props.idea.tags`：父组件把服务端返回的想法覆盖本地要等下一次渲染，
 * 刚存上的那一版短时间内对不上 —— 那时候会被误判成「还有未保存的改动」。
 */
const serverTags = ref<string[]>([]);

/**
 * 还没落库的那一版标签（null = 没有）。
 *
 * 收起编辑器时**不销毁**用户敲的东西：这一版留在这儿，下次打开标签编辑器
 * 会捡回来（并再存一次），用户不用重敲一遍。
 *
 * 只在「收起的那一刻」写：编辑器开着的时候草稿本来就在 {@link tagDraft} 里，
 * 不需要在这里存第二份。
 */
const unsavedTags = ref<string[] | null>(null);

/**
 * 标签集合的规范形式：去空白、丢空串、按大小写不敏感去重、再排序。
 *
 * 跟后端的口径一致（`NormalizeTags` 大小写不敏感去重，读回来按名称排序）：
 * 服务端存的是「Python」、用户写的是「python」，在服务端这是同一个标签 ——
 * 不按同一口径比较的话，用户刚存好就被问「还有未保存的改动吗」。
 */
function normalizeTags(tags: readonly string[]): string[] {
  const names = new Set<string>();
  for (const tag of tags) {
    const name = tag.trim().toLowerCase();
    if (name) {
      names.add(name);
    }
  }
  return [...names].sort();
}

/**
 * 两批标签是不是同一批（顺序、大小写、首尾空白都不算）。
 *
 * 必须按集合比，不能比数组：服务端存的是规范化的结果（去首尾空白、
 * 大小写不敏感去重、按名称排序），用户草稿是按敲入顺序排的 ——
 * 刚存好就比数组的话，每次都会被误判成「还有未保存的改动」。
 */
function sameTags(left: readonly string[], right: readonly string[]): boolean {
  const a = normalizeTags(left);
  const b = normalizeTags(right);
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

/** 父组件把服务端返回的想法覆盖本地时，同步一下「服务端当前值」。 */
watch(
  () => props.idea.tags,
  (tags) => {
    serverTags.value = [...tags];
  },
  { immediate: true },
);

/** 删除的二次确认。 */
const confirmingDelete = ref(false);

/**
 * 长按动作单是否展开。
 *
 * 窄屏的主入口：整条长按（只认 touch/pen，见 {@link useLongPress}）或点
 * 「更多操作」呼出。桌面上这颗触发钮 display:none、长按也不认鼠标，
 * 这个状态到不了桌面 —— 桌面交互一条没动。
 */
const sheetOpen = ref(false);

const longPressHandlers = useLongPress({
  onLongPress: () => {
    sheetOpen.value = true;
  },
});

/*
 * 标签 chips 上放开了文本选择（见 ≤767px 的样式豁免）：起点落在 chips 里的
 * 按压不进长按计时 —— 否则系统的选择放大镜和动作单会在同一次长按里同时出现。
 * contextmenu 同理放行，Android 长按标签的选择工具条才出得来。
 * 行内其它区域的 long-press 不受影响。
 */
const pressStartedInTags = (e: Event): boolean =>
  e.target instanceof Element && e.target.closest('.meta__tags') !== null;

const rowLongPressHandlers = {
  ...longPressHandlers,
  onPointerdown: (e: PointerEvent) => {
    if (pressStartedInTags(e)) return;
    longPressHandlers.onPointerdown(e);
  },
  onContextmenu: (e: MouseEvent) => {
    if (pressStartedInTags(e)) return;
    longPressHandlers.onContextmenu(e);
  },
};

/**
 * 某个字段的命中位置。
 *
 * `matches` 只在**带关键词**的响应里有（不带关键词时后端整个省略这个键），
 * SSE 推来的增量条目也没有 —— 没有命中位置就是不高亮，渲染结果跟以前一样。
 */
function matchesOf(field: SearchMatch['field']): SearchMatch[] {
  return (props.idea.matches ?? []).filter((match) => match.field === field);
}

/**
 * 正文的片段（命中的那几段渲染成 `<mark>`）。
 *
 * 正文是**全文**（含首行）：想法没有标题了，界面上也就没有「标题层」——
 * 同一句话在一条卡片里出现两次、首行被吃掉，两种都不行。
 *
 * 命中的位置由服务端给（相对**完整原文**的字符区间），所以先按整段原文切。
 */
const bodySegments = computed(() =>
  flattenLines(highlightLines(props.idea.content, matchesOf('content'))),
);

/**
 * 每枚标签 chip 要不要标记（关键词打在标签名上时，chips 是它的渲染面）。
 *
 * 「project」字段的命中在卡片上没有渲染面 —— 卡片不显示项目名，
 * 那个字段留在 matches 里是为了接口自洽（设计文档 §12.3）。
 */
const tagHits = computed(() => tagHitFlags(props.idea.tags, matchesOf('tags')));

/** 这条想法的短文本（正文首行，截断到约 40 字）—— 勾选框的可访问名称用它。 */
const accessibleName = computed(() => firstLine(props.idea.content));

/** 进入编辑态。 */
function startEdit(): void {
  draft.value = props.idea.content;
  editing.value = true;
  void focusEditor();
}

/** 退出编辑态，不保存。 */
function cancelEdit(): void {
  editing.value = false;
  draft.value = '';
  // 攒着的那一版也不存了：用户明确说了不要。
  pendingContent.value = null;
}

/**
 * 存正文。
 *
 * 在飞时（同一条目上别的写操作在跑）**不能直接丢掉这次保存**：
 * 用户点走了就以为存好了，实际既没落库也没有任何提示。
 * 所以先把草稿攒着（`pendingContent`），等在飞自动补存。
 */
async function saveEdit(): Promise<void> {
  if (!editing.value) {
    return;
  }
  if (props.busy) {
    // 内容没变就没什么要补存的（省掉一次没必要的请求）。
    if (draft.value !== props.idea.content) {
      pendingContent.value = { seq: ++contentSeq, content: draft.value };
    }
    return;
  }
  if (draft.value === props.idea.content) {
    // 一点没改：没什么要存的，直接收起编辑态（别为一次空改动发请求）。
    editing.value = false;
    draft.value = '';
    return;
  }
  const content = draft.value;
  const seq = ++contentSeq;
  const outcome = await saveContent(content, seq);
  if (outcome === 'busy') {
    // 被在飞保护挡下了：这次压根没发出去 —— 攒着，等在飞结束再补存。
    // （期间用户又改过、已经攒了更新的那一版的话，更新的那版留着 —— 它才是用户要的。）
    if (!pendingContent.value || pendingContent.value.seq < seq) {
      pendingContent.value = { seq, content };
    }
  }
}

/**
 * 真的发一次保存。
 *
 * @param seq 这一版正文的序号（用来判断回来的结果是不是已经过时）。
 * @returns 保存结果。`'busy'` = 被在飞保护挡下，**这次压根没发出去** ——
 *   调用方要把它重新入队，等在飞结束再补存。
 *   （不能当失败处理：失败有提示，用户知道没存上；被挡下若也当失败，
 *   这一版改动就既没落库也没提示 —— 静默丢。）
 */
async function saveContent(content: string, seq: number): Promise<SaveOutcome> {
  const outcome = await props
    .onSaveContent(props.idea.id, content)
    .catch(() => 'failed' as SaveOutcome);
  if (outcome === 'saved') {
    // 存的还是当前草稿才收起编辑态（期间用户又改过就别动他的新草稿）。
    if (draft.value === content) {
      editing.value = false;
      draft.value = '';
    }
    // 攒着的那一版不比这次新 → 已被这次覆盖，清掉（更新的那一版留着）。
    if (pendingContent.value && pendingContent.value.seq <= seq) {
      pendingContent.value = null;
    }
  }
  return outcome;
}

/** 把焦点放进编辑框（进来就能接着改）。 */
async function focusEditor(): Promise<void> {
  await nextTick();
  editor.value?.focus();
}

/** 编辑框里的按键：Ctrl+Enter 保存、Esc 取消。 */
function onEditorKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    void saveEdit();
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    cancelEdit();
  }
}

/** 进入标签编辑态。 */
function startTagEdit(): void {
  // 上次收起时还没落库的那一版：捡回来（用户不用重敲一遍）。
  const restored = unsavedTags.value;
  // 服务端那边已经存上了（别处改的）就不用捡了。
  const pending = restored !== null && !sameTags(restored, serverTags.value);
  tagDraft.value = pending ? [...restored] : [...serverTags.value];
  tagEditing.value = true;
  if (pending) {
    // 捡回来的那版还没落库：再存一次（上次多半是网络断了）。
    // **静默**：用户只是打开编辑器看看、没改任何东西 ——
    // 失败不该弹「保存标签失败」，那会让人莫名其妙（他没保存过）。
    // （`unsavedTags` 不在这里清：存上了由 saveTags 清；没存上就留着，下次再捡。）
    void onTagsChange(tagDraft.value, { silent: true });
  }
}

/**
 * 收起标签编辑器。
 *
 * 草稿跟服务端当前值不一致 = 还有没存上的改动（多半是上一次保存失败了）。
 * 这时要**再问一句**才收起：保存失败只是一闪而过的提示，用户过会儿就忘了
 * 刚才有东西没存上，直接收起就把那次改动静默丢了 —— 那是真丢，不是丢了个显示。
 *
 * 这一句不是为了拦住用户，是为了**不静默地丢东西**：
 * - 用户不点头 → 不收起，草稿原样留着（可以直接再存一次）；
 * - 用户点了「确定」→ 收起，但那份没存上的改动**不扔**：记在 {@link unsavedTags} 里，
 *   下次打开标签编辑器会捡回来（并再存一次）。
 */
function closeTagEdit(): void {
  if (!sameTags(tagDraft.value, serverTags.value)) {
    const confirmed = window.confirm(
      '还有未保存的改动，确定收起？改动会保留，重新打开标签时会再存一次。',
    );
    if (!confirmed) {
      // 用户不点头：不收起，草稿还在（编辑器留着，可以直接再存一次）。
      return;
    }
    unsavedTags.value = [...tagDraft.value];
  }
  tagEditing.value = false;
  tagDraft.value = [];
}

/** 点「标签」：开着就收起，没开就打开。 */
function toggleTagEdit(): void {
  if (tagEditing.value) {
    closeTagEdit();
    return;
  }
  startTagEdit();
}

/**
 * 标签改动的序号：每次改动 +1。
 *
 * 用来判断「攒着的那一版」是不是已经过时了：用户连着改标签时，
 * 先发出去的那次保存可能回来得很晚 —— 那时用户又改了，
 * 回来的这一版就不该覆盖更新的那一版。
 */
let tagSeq = 0;

/**
 * 已经落到服务端的最新那一版的序号。
 *
 * 两次保存的响应可能**乱序**回来（后发的那次先到）：这时后到的那次是旧的一版，
 * 不能拿它覆盖「服务端当前值」—— 否则界面会显示一个比实际旧的标签集。
 */
let savedTagSeq = 0;

/**
 * 发一次标签保存。
 *
 * @param seq 这一版改动的序号（用来判断回来的结果是不是已经过时）。
 * @returns 保存结果。`'busy'` = 被在飞保护挡下，**这次压根没发出去** ——
 *   调用方要把它重新入队，等在飞结束再补存（不能当失败处理：
 *   失败有提示，用户知道没存上；被挡下若也当失败，这次改动就静默没了）。
 */
async function saveTags(
  tags: string[],
  options: SaveOptions,
  seq: number,
): Promise<SaveOutcome> {
  const outcome = await props
    .onSaveTags(props.idea.id, tags, options)
    .catch(() => 'failed' as SaveOutcome);
  if (outcome === 'saved') {
    // 乱序回来的旧一版不覆盖新的（后发的那次先到了）。
    if (seq >= savedTagSeq) {
      savedTagSeq = seq;
      serverTags.value = [...tags];
      // 存上了，之前攒着的那一版（没落库的）就没意义了。
      unsavedTags.value = null;
    }
    // 攒着的那一版不比这次新 → 已被这次覆盖，清掉（更新的那一版留着）。
    if (pendingTags.value && pendingTags.value.seq <= seq) {
      pendingTags.value = null;
    }
  }
  return outcome;
}

/**
 * 标签变了：立刻存。**存好了不收起编辑器**，失败留在里面（草稿不丢）。
 *
 * 收起是用户自己的动作（点「✓ 完成编辑」）：编辑标签是**一段连续的会话**
 * —— 输入框 + 自动补全 + 回车确认 + × 删除。中途每次落库就收起的话，
 * 加第二个标签要重新点一次「🏷 标签」，删第二个标签也要重新打开（打开后 × 才存在）。
 *
 * 在飞时（自己的保存，或别的操作）先攒着，等在飞结束再存 ——
 * 用户连按两下回车，第二个标签不能因为快了一点就没了。
 *
 * 存上了就把「服务端当前值」更新成这一版：父组件覆盖 `props.idea` 要等下一次渲染，
 * 那之前收起的判断会拿旧值跟新草稿比，误判成「还有未保存的改动」。
 *
 * @param options.silent 失败时不弹提示（自动补存用：用户没改任何东西）。
 * @returns 保存结果（`'busy'` = 被在飞保护挡下，这次压根没发出去）。
 */
async function onTagsChange(next: string[], options?: SaveOptions): Promise<SaveOutcome> {
  tagDraft.value = next;
  const seq = ++tagSeq;
  const opts: SaveOptions = { silent: options?.silent ?? false };
  if (props.busy) {
    // 在飞：先攒着，等在飞结束再补存。
    pendingTags.value = { seq, tags: next, silent: opts.silent };
    return 'busy';
  }
  const outcome = await saveTags(next, opts, seq);
  if (outcome === 'busy' && (!pendingTags.value || pendingTags.value.seq < seq)) {
    // 被在飞保护挡下了：这次压根没发出去 —— 攒着，等在飞结束再补存。
    // （期间用户又改过的话，攒着的该是更新的那一版。）
    pendingTags.value = { seq, tags: next, silent: opts.silent };
  }
  return outcome;
}

/** 补存进行中（防止 watch 连续触发时并发补存）。 */
let flushing = false;

/** 补存期间又来了一次触发：这一轮结束后再补一轮。 */
let flushAgain = false;

/**
 * 在飞的操作结束了：把刚才没存上的那一版补存。
 *
 * 那次保存被在飞保护挡下了（同一个条目同时只允许一个写操作）。
 *
 * **必须串行**：正文与标签分两次发，不能并发 ——
 * 并发的话第二个请求会被在飞保护挡下（第一个请求刚发出时父组件就把这条
 * 标成在飞了），而那一版改动既没落库也没有任何提示：静默丢。
 */
async function flushPending(): Promise<void> {
  if (flushing) {
    // 已经有一轮在补了：这一轮结束后再补一轮（别并发发两个写）。
    flushAgain = true;
    return;
  }
  flushing = true;
  try {
    do {
      flushAgain = false;
      await flushOnce();
    } while (flushAgain);
  } finally {
    flushing = false;
  }
}

/**
 * 补存一轮：先正文、再标签（串行，见 {@link flushPending}）。
 *
 * 这里**直接调** {@link saveContent} / {@link saveTags}，不走
 * {@link onTagsChange} 的「在飞就先攒着」那条路：
 * 补存就是在飞结束时做的，此刻 `props.busy` 可能还是旧值（父组件刚释放、
 * 子组件还没重渲染），拿它当依据会把该发的请求又攒回去。
 * 真正准的是父组件的守卫 —— 它挡下了就回 `'busy'`，我们再攒回去。
 *
 * 循环着补：补存期间用户可能又改了（新的改动会再攒进来），
 * 一次补完再回头看有没有新的 —— 别让新攒下的那版等到下一次在飞结束。
 */
async function flushOnce(): Promise<void> {
  for (;;) {
    const content = pendingContent.value;
    if (content !== null) {
      pendingContent.value = null;
      // 内容跟服务端已经一致了就别再存一次（刚那次保存其实已经存上了）。
      if (editing.value && content.content !== props.idea.content) {
        const outcome = await saveContent(content.content, content.seq);
        if (outcome === 'busy') {
          // 被在飞保护挡下了：这一版还在，放回去等下一次在飞结束再补存。
          // （期间攒了更新的那一版的话，那一版才是用户要的 —— 别覆盖它。）
          if (pendingContent.value === null) {
            pendingContent.value = content;
          }
          // 别在这儿死循环：等下一次在飞结束（父组件会再翻转 busy）再补。
          return;
        }
      }
      continue;
    }
    // 正文这次结束了（无论成功失败），再看标签有没有攒着。
    const tags = pendingTags.value;
    if (tags !== null) {
      pendingTags.value = null;
      const outcome = await saveTags(tags.tags, { silent: tags.silent }, tags.seq);
      if (outcome === 'busy') {
        if (pendingTags.value === null) {
          pendingTags.value = tags;
        }
        return;
      }
      continue;
    }
    return;
  }
}

watch(
  () => props.busy,
  (busy) => {
    if (busy) {
      return;
    }
    void flushPending();
  },
);

/** 点「删除」：先问一句，别真删。 */
function requestDelete(): void {
  confirmingDelete.value = true;
}

/** 不删了。 */
function cancelDelete(): void {
  confirmingDelete.value = false;
}

/** 确认删除。 */
function confirmDelete(): void {
  confirmingDelete.value = false;
  emit('delete', props.idea.id);
}

/* ── 长按动作单（窄屏主入口，模板尾部挂载）────────────────────────────── */

/*
 * 三个动作头部都有在飞守卫（`props.busy` 就返回）：桌面按钮是拿
 * `:disabled="busy"` 挡的，动作单的动作项没有 disabled —— 父组件的在飞
 * 保护是静默丢弃，动作发出去也会被丢，界面却摆出一副「做了」的样子，
 * 假反馈比没反馈糟。守卫只拦「动作落地」：sheet 自己 emit 的 close
 * 照常到达，面板照样收走（开着的单子留在原地更没法点）。
 */

/** 动作单「标记完成」：与桌面完成按钮同一条 emit，发完把单子收走。 */
function onSheetToggleDone(): void {
  if (props.busy) {
    return;
  }
  emit('toggle-done', props.idea.id);
  sheetOpen.value = false;
}

/** 动作单「编辑标签」：复用桌面「🏷 标签」的同一条路径（草稿恢复、静默补存都在里面）。 */
function onSheetEditTags(): void {
  if (props.busy) {
    return;
  }
  startTagEdit();
  sheetOpen.value = false;
}

/**
 * 动作单「删除」：软删，不二次确认 —— 窄屏上没有地方摆确认条，而且删除可逆
 * （回收站可捞回），提示一声就够。桌面「问一句再删」的路径保持原样。
 */
function onSheetRemove(): void {
  if (props.busy) {
    return;
  }
  emit('delete', props.idea.id);
  showToast('已进回收站');
  sheetOpen.value = false;
}
</script>

<template>
  <article
    class="idea"
    :class="{ 'idea--done': idea.done, 'idea--selected': selected, highlight }"
    :data-idea-id="idea.id"
    v-bind="rowLongPressHandlers"
  >
    <!--
      长按手势绑在整条上（事件名是 on* 形式，v-bind 一把展开成 pointer/contextmenu 监听）：
      窄屏的主入口；桌面鼠标不参与长按（见 useLongPress 的 touch/pen 限定）。
    -->

    <!--
      勾选框：正文的左边那一栏。
      桌面端悬停/聚焦才显形（见样式里的媒体查询），窄屏与无悬停能力的设备常驻。
    -->
    <input
      class="select"
      type="checkbox"
      data-hover-only
      :checked="selected"
      :aria-label="`选择 ${accessibleName}`"
      @change="emit('toggle-select', idea.id)"
    />

    <!-- 正文一律按纯文本渲染（插值），绝不用 v-html：内容是用户随手写的，
         里面可能有 <b>、& 之类的字符，按 HTML 解析会被吞掉或变成注入。
         搜索命中时按区间切成片段，命中的那几段包 <mark>。 -->
    <textarea
      v-if="editing"
      ref="editor"
      v-model="draft"
      class="editor"
      rows="4"
      aria-label="编辑正文"
      :disabled="busy"
      @blur="saveEdit"
      @keydown="onEditorKeydown"
    ></textarea>
    <div v-else class="body" title="点击编辑" @click="startEdit">
      <template v-for="(segment, index) in bodySegments" :key="index">
        <mark v-if="segment.marked">{{ segment.text }}</mark>
        <template v-else>{{ segment.text }}</template>
      </template>
    </div>

    <TagEditor
      v-if="tagEditing"
      class="idea__tag-editor"
      v-model:value="tagDraft"
      :suggest="suggest"
      @update:value="onTagsChange"
    />

    <!--
      meta 行：完成态、标签 chips、编号、时间、🏷 与 🗑。

      顺序照规格 §D3 的排法；编号与时间紧挨着（编号是「位置」，不是身份）。
    -->
    <div class="meta">
      <!-- 完成态：一个小圆圈，常驻（翻看整理时最常用的动作）。 -->
      <button
        class="meta__done"
        type="button"
        :disabled="busy"
        :aria-pressed="idea.done"
        :aria-label="idea.done ? '已完成' : '标记完成'"
        @click="emit('toggle-done', idea.id)"
      >
        {{ idea.done ? '●' : '○' }}
      </button>

      <!--
        完成圆点：窄屏 meta 行里的完成态指示（纯展示，aria-hidden 不进读屏树 ——
        「切完成」的语义随「更多操作」动作单走，完成态符号退化为纯显示）。
        桌面由样式藏起（那边有真按钮）。
      -->
      <span class="meta__done-dot" aria-hidden="true">{{ idea.done ? '●' : '○' }}</span>

      <!--
        标签 chips：常驻（有才显示）。
        class 名保留 `.tags` / `.chip`（旧样式与断言按它们选），
        `.meta__tags` 是它在 meta 行里的位置钩子。
      -->
      <ul v-if="!tagEditing && idea.tags.length > 0" class="tags meta__tags">
        <!-- 关键词打在标签名上时，命中的 chip 也包 <mark>（与正文同一套样式）。
             按「整枚 chip」标，不做片段级 —— 标签很短，整枚看得清。 -->
        <li v-for="(tag, index) in idea.tags" :key="tag" class="chip">
          <mark v-if="tagHits[index]">{{ tag }}</mark>
          <template v-else>{{ tag }}</template>
        </li>
        <!-- 第三枚起窄屏整枚藏掉（见 ≤767px 样式），枚数折进这枚徽标；桌面由样式藏起。 -->
        <li v-if="idea.tags.length > 2" class="chip chip--more">+{{ idea.tags.length - 2 }}</li>
      </ul>

      <!-- 编号：淡色圆底 + 普通数字（不用 ①②③ —— 一页有 101 条，带圈字符没一致的写法）。 -->
      <span class="meta__num num">{{ position }}</span>

      <time class="meta__time">{{ formatRelativeTime(idea.updatedAt) }}</time>

      <!--
        🏷 与 🗑：低频动作，桌面上悬停/聚焦才显形。
        可见的是字形，名字给在 aria-label 上（屏幕阅读器读到的是完整名字）。
      -->
      <button
        class="meta__action meta__action--tags"
        type="button"
        data-hover-only
        :disabled="busy"
        :aria-label="tagEditing ? '✓ 完成编辑' : '🏷 标签'"
        @click="toggleTagEdit"
      >
        {{ tagEditing ? '✓' : '🏷' }}
      </button>
      <button
        class="meta__action meta__action--delete"
        type="button"
        data-hover-only
        :disabled="busy"
        aria-label="🗑 删除"
        @click="requestDelete"
      >
        🗑
      </button>

      <!--
        更多操作：窄屏动作单的触发钮。
        窄屏上整条长按是主入口，这颗钮平时隐形（见 ≤767px 样式），
        键盘 Tab 到它时显形 —— 隐藏控件不得是唯一入口；
        完成态语义随键盘路径挂在 aria-pressed 上。桌面 display:none，不参与。
      -->
      <button
        class="meta__more"
        type="button"
        aria-label="更多操作"
        aria-haspopup="true"
        :aria-pressed="idea.done"
        @click="sheetOpen = true"
      >
        ⋯
      </button>
    </div>

    <div v-if="confirmingDelete" class="confirm">
      <span class="confirm__text">删除这条？它会进回收站。</span>
      <!-- 在飞时禁用：删除请求被在飞保护挡下的话，用户点了会「没反应」
           （父组件的守卫是静默返回的）。按钮禁用本身就是可见反馈。 -->
      <button class="confirm__delete" type="button" :disabled="busy" @click="confirmDelete">
        确认删除
      </button>
      <button class="confirm__cancel" type="button" @click="cancelDelete">取消</button>
    </div>

    <!--
      窄屏动作单：长按或「更多操作」呼出，动作直接在本条上落地
      （Teleport 到 body 由组件自己处理）。任一动作 / 遮罩 / Esc 后它都会
      emit close，这里把 open 翻回去。
    -->
    <IdeaActionSheet
      :open="sheetOpen"
      :idea="idea"
      @close="sheetOpen = false"
      @toggle-done="onSheetToggleDone"
      @edit-tags="onSheetEditTags"
      @remove="onSheetRemove"
    />
  </article>
</template>

<style scoped>
/*
 * 卡片 = 「一整块正文 + 底部 meta 行」。
 *
 * 两列网格：左列是勾选框（正文左边的窄栏），右列是正文；
 * 标签编辑器、meta 行与删除确认条横跨两列，各占一行。
 */
.idea {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  column-gap: 8px;
  align-items: start;
  padding: 9px 11px 7px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--panel);
  box-shadow: var(--shadow);
  /*
   * 焦点滚动时留出过滤行的高度。
   *
   * 宽屏上过滤行是 sticky 的（钉在列表顶上，不随内容滚走）——
   * 不留这一段的话，Tab 到正好被它盖住的那张卡片时，浏览器会把它滚到
   * 视口顶上，那儿正压在过滤行底下：焦点到了，用户却看不见焦点在哪。
   * 56px ≈ 过滤行在宽屏上的高度（含 padding），窄屏上过滤行不钉着，
   * 多留的这点空隙无害。
   */
  scroll-margin-top: 56px;
}

.idea--selected {
  border-color: var(--accent);
}

/*
 * 深链定位后的高亮：闪一下，告诉用户「找的就是这条」。
 * 页面层 1.5 秒后把这个类撤掉。
 */
.idea.highlight {
  border-color: var(--accent);
  animation: idea-highlight 1.5s ease-out;
}

@keyframes idea-highlight {
  from {
    background: var(--chip-bg);
  }

  to {
    background: var(--panel);
  }
}

.idea--done .body {
  color: var(--muted);
  text-decoration: line-through;
}

/*
 * 勾选框：正文左边的窄栏。
 *
 * 顶对齐（不是居中）：窄屏那个 32×32 的自绘复选框基线在下边缘，
 * 居中/基线对齐都会把正文顶下去一截。
 */
.select {
  grid-column: 1;
  grid-row: 1;
  align-self: start;
}

.body {
  grid-column: 2;
  grid-row: 1;
  min-height: 1.6em;
  font-size: 12.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  cursor: text;
  /*
   * 正文截断到 3 行（宽屏窄屏都是 3 行）。
   *
   * 用 -webkit-line-clamp（不是 max-height + overflow: hidden）：
   * 前者能正确收尾加省略号，后者在多行文本上收得很生硬。
   */
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}

/*
 * 搜索命中的高亮。
 *
 * <mark> 的浏览器默认样式是黄底黑字，在暗色主题里很扎眼 ——
 * 换成主题的强调色，亮暗两套主题下都看得清。
 */
.body mark,
.chip mark {
  background: var(--accent);
  color: var(--accent-fg);
  border-radius: 3px;
}

/* 编辑态：编辑框占正文那一格（勾选框左边，正文右边）。 */
.editor {
  grid-column: 2;
  grid-row: 1;
  display: block;
  width: 100%;
  resize: vertical;
}

/* 标签编辑器：横跨两列，排在 meta 行上方。 */
.idea__tag-editor {
  grid-column: 1 / -1;
}

/*
 * meta 行：完成态、标签 chips、编号、时间、🏷 与 🗑。
 *
 * 整行（横跨两列），排在正文下面。
 */
.meta {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  font-size: 10.5px;
}

/* 完成态：一个小圆圈，常驻（翻看整理时最常用的动作）。 */
.meta__done {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border-radius: 999px;
  font-size: 11px;
  line-height: 1;
}

/*
 * 完成圆点：窄屏 meta 行里的完成态指示（纯展示，见模板注释）。
 * 桌面默认不显示 —— 桌面有真的完成按钮，再画一个圆点是噪音；
 * 窄屏的显示写在 ≤767px 的样式块里。
 */
.meta__done-dot {
  display: none;
}

/* 编号：淡色圆底 + 普通数字（不用 ①②③ —— 一页有 101 条，带圈字符没一致的写法）。 */
.meta__num {
  flex: none;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--chip-bg);
  font-size: 10.5px;
  /* 等宽数字：一页上 1、2、…、101 排下来，位数不同的话字宽不同，
     看着是「跳」的（编号是位置，用户会拿它跟别的编号比）。 */
  font-variant-numeric: tabular-nums;
}

.meta__time {
  flex: none;
  color: var(--muted);
  white-space: nowrap;
}

/* 🏷 与 🗑：低频动作，桌面上悬停/聚焦才显形。 */
.meta__action {
  flex: none;
  padding: 2px 6px;
  font-size: 11px;
}

.meta__action--delete {
  color: var(--danger);
}

/*
 * 「更多操作」触发钮：只服务窄屏（那边动作单是主入口，见模板注释）。
 * 桌面上有全套可见/悬停控件，这颗钮不参与 —— 默认藏死，窄屏再按需显形。
 */
.meta__more {
  display: none;
}

/* 标签 chips：常驻（有才显示）。 */
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

/* 窄栏里放不下时，chips 自己在里面换行，不要把 meta 行撑破。 */
.meta__tags {
  min-width: 0;
}

.chip {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--chip-bg);
  font-size: 10.5px;
}

/*
 * 「+N」徽标：窄屏 chips 截断后多出来的枚数的折页（第三枚起整枚藏掉，
 * 见 ≤767px 样式块）。桌面 chips 换行全展示，这个徽标不该出现。
 */
.chip--more {
  display: none;
}

/* 请求在飞：按钮不可点，别让它看起来还能按。 */
.meta__done:disabled,
.meta__action:disabled,
/* 确认条里的「确认删除」也算：它同样会在请求在飞时被禁用
   （旧模板给它带 action class，命中过同一条 :disabled 规则；
   拆掉 action 后漏了它 —— 禁用着却与可点时长得一样）。 */
.confirm__delete:disabled {
  opacity: 0.5;
  cursor: default;
}

/* 删除的二次确认条：横跨两列，排在 meta 行下面。 */
.confirm {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  padding: 6px 8px;
  border: 1px solid var(--danger);
  border-radius: 6px;
}

.confirm__text {
  flex: 1;
  font-size: 12px;
}

.confirm__delete,
.confirm__cancel {
  padding: 2px 8px;
  font-size: 12px;
}

/*
 * 桌面端（宽屏 + 有悬停能力）：勾选框与 🏷🗑 悬停/聚焦才显形。
 *
 * 键盘 Tab 到它们时也必须显形（:focus-within）——
 * 悬停才显形的按钮不能是某个操作的「唯一入口」。
 */
@media (min-width: 768px) and (hover: hover) {
  .idea .select,
  .idea .meta__action {
    opacity: 0;
    /*
     * 隐藏态**不参与命中测试**。
     *
     * opacity 不影响命中测试：光靠 opacity: 0 的话，桌面上有一个**看不见
     * 但能点**的 🗑（点它弹出删除确认条）、🏷（点它打开标签编辑器），
     * 还有一个看不见但能点的复选框（点它会静默勾选、批量条冒出来）。
     * 这次重设计把 🗑 挪到了卡片右下角 —— 恰好是鼠标扫过卡片时最常经过的
     * 位置，「用户一眼看不出来就点到了隐藏控件」的误触面最大。
     *
     * 用 pointer-events 而不是 visibility: hidden —— 后者会把元素从
     * **Tab 顺序**里也摘掉，键盘用户就够不着它了。
     * pointer-events 只挡鼠标指针：Tab 仍能聚焦，:focus-within 会让它显形。
     */
    pointer-events: none;
    transition: opacity 120ms ease-in-out;
  }

  .idea:hover .select,
  .idea:hover .meta__action,
  .idea:focus-within .select,
  .idea:focus-within .meta__action {
    opacity: 1;
    pointer-events: auto;
  }
}

/*
 * 窄屏（≤767px）或这台设备没有悬停能力：一律常驻。
 *
 * 用媒体查询判断，不用 JS（JS 的 ontouchstart 会把「触屏笔记本」误判成纯触屏）。
 */
@media (max-width: 767px), (hover: none) {
  .idea .select,
  .idea .meta__action {
    opacity: 1;
    /* 常驻 = 一直能点（别把上面那条隐藏态的 pointer-events 带过来）。 */
    pointer-events: auto;
  }
}

/*
 * 窄屏（≤767px）：条目不再是「一张卡片」，是一行。
 *
 * 手机上列表是拿来快速翻的：卡片盒（边框/圆角/底色/阴影）全是留白噪音，
 * 拆掉后条与条之间只剩一条底边；正文字号放大、不截断，整条读完；
 * 低频动作（完成/标签/删除）全部收进长按动作单，meta 行只留状态与信息。
 *
 * 勾选框：原生复选框只有 13×13，手指根本点不中 ——
 * 窄屏上改成自绘的 32×32 方框（勾在中间），外观与其它输入控件一致。
 */
@media (max-width: 767px) {
  /* 拆卡片盒：整宽一行，条间只用一条底边分隔（scroll-margin-top 沿用桌面值）。 */
  .idea {
    padding: 8px 0;
    border: none;
    border-bottom: 1px solid var(--border);
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    /*
     * 长按是条目的主手势：系统的文本选择（iOS 长按出放大镜/选择柄）与
     * 触摸长按菜单（-webkit-touch-callout）会跟它抢，整个条目上压掉。
     * 代价是阅读态不能划选复制正文，复制由动作单的「复制正文」承担；
     * 编辑态的 textarea 不受影响 —— 可编辑元素的选字行为由编辑上下文
     * 决定（user-select 的 auto/contain 语义），不继承这层 none。
     */
    user-select: none;
    -webkit-touch-callout: none;
  }

  /*
   * 标签 chips 是上面的豁免区：长按标签 = 原生选中复制（与电脑版一致），
   * 手势边界由脚本侧的 pressStartedInTags 保证（起点在 chips 里的按压
   * 不进长按计时，动作单不会跟选择放大镜抢）。
   */
  .meta__tags,
  .meta__tags .chip {
    user-select: text;
    -webkit-touch-callout: default;
  }

  /* 多选勾中的行：卡片盒没了，改拿底色标（行化后描边看不见，底色更醒目）。 */
  .idea--selected {
    background: var(--chip-bg);
  }

  /* 深链高亮的收尾色跟着底色走：行化后条目底是透明的。 */
  @keyframes idea-highlight {
    from {
      background: var(--chip-bg);
    }

    to {
      background: transparent;
    }
  }

  /* 正文：手机上字号放大一档、读全文（桌面截 3 行是给扫视用的，窄屏是精读）。 */
  .body {
    font-size: 14px;
    line-height: 1.5;
    -webkit-line-clamp: none;
    overflow: visible;
  }

  /* meta 行压成一条细信息行（高 ~20px；字号比桌面大一丁点保可读）。 */
  .meta {
    /* 「更多操作」钮绝对定位在这里（脱流，32×32 不把薄行撑高，见下条）。 */
    position: relative;
    min-height: 20px;
    font-size: 11px;
  }

  /*
   * 桌面件收走：完成按钮、🏷🗑、删除确认条都从窄屏退场，
   * 这些动作在窄屏全部从长按动作单走（可见控件只剩勾选框）。
   */
  .meta__done,
  .meta__action,
  .confirm {
    display: none;
  }

  /* 完成圆点顶替完成按钮：只画状态，动作在动作单里。 */
  .meta__done-dot {
    display: inline-block;
  }

  /*
   * chips 单行截断（设计稿：不折行，折行会破薄行高度）：
   * 基线的 `flex-wrap: wrap` 在窄屏收成不换行，放不下时**整行**在右端
   * 被 overflow 裁掉（数量上限由「+N」徽标兜底，完整标签列表在标签
   * 编辑器里看）。`.meta__tags` 自带 `min-width: 0`，才缩得进 meta 行。
   */
  .meta__tags {
    flex-wrap: nowrap;
    overflow: hidden;
  }

  /* 长标签自身也不折行：chip 内部折行同样会把薄行撑破，整枚跟着单行走。 */
  .chip {
    white-space: nowrap;
  }

  /* 第三枚起整枚藏掉，枚数折进「+N」徽标。 */
  .chip:nth-child(n+3):not(.chip--more) {
    display: none;
  }

  .chip--more {
    display: inline-block;
  }

  /*
   * 「更多操作」触发钮：平时隐形 —— 整条长按才是主入口，一颗常驻的小钮
   * 会把「按住条目」误教成「去点按钮」。但键盘 Tab 到它时必须显形
   * （隐藏控件不得是唯一入口）；隐形态 pointer-events: none 接不住误触，
   * 显形时还给 auto（与桌面悬停件同一套手法，见上面的桌面媒体查询）。
   *
   * 绝对定位挂在行右端：32×32 的点按面积会把 ~20px 的薄 meta 行撑回 32px，
   * opacity: 0 不脱流，两者不可兼得 —— 脱流才保得住薄行。代价是显形那一瞬
   * 按钮悬在行右端、可能盖住时间文本：只有键盘聚焦时可见、焦点一走就隐形，
   * 拿这点瞬时遮挡换常驻 20px 薄行，值。
   */
  .meta__more {
    position: absolute;
    right: 0;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 32px;
    min-height: 32px;
    opacity: 0;
    pointer-events: none;
  }

  .idea:focus-within .meta__more {
    opacity: 1;
    pointer-events: auto;
  }

  /* 勾选框：32×32 自绘（命中面积；勾选中画一个粗对勾）。 */
  .select {
    appearance: none;
    -webkit-appearance: none;
    display: grid;
    place-content: center;
    width: 32px;
    height: 32px;
    margin: 0;
    padding: 0;
    cursor: pointer;
  }

  .select:checked::after {
    content: '';
    width: 7px;
    height: 13px;
    border: solid var(--accent);
    border-width: 0 2px 2px 0;
    transform: rotate(45deg) translate(-1px, -1px);
  }
}
</style>
