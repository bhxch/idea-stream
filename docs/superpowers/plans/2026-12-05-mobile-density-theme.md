# 移动端密度行化 + 主题设置 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 手动主题四档(跟随系统/浅色/深色/AMOLED)+ 移动端想法列表行化(去卡片盒、薄 meta 行、长按动作单),桌面端零视觉变化。

**Architecture:** 主题走 localStorage(键 `idea.theme`)+ `data-theme` 属性 + theme.css 四档令牌,index.html 首帧内联脚本防错色闪烁;移动端行化只动 ≤767px 的样式与交互,长按动作用 pointer 事件组合式实现,动作单是 Teleport 到 body 的底部面板,挂在 MessageItem 内部(不需要 HomePage 接线)。

**Tech Stack:** Vue 3.5 `<script setup>` + TS strict、Vitest 3 + jsdom、Playwright;无 UI 框架、无 Pinia(模块级单例)。

**Spec:** `docs/superpowers/specs/2026-12-05-mobile-density-theme-design.md`(口径与取舍以它为准;本计划只补文件、名字、签名与测试)。

## Global Constraints

- 桌面端(≥768px)**零视觉变化**;任何新样式只进 ≤767px 媒体查询。
- 触摸目标:≤767px 可见可点控件 ≥32×32(规格 §6.10);动作单项 ≥44px。
- 移动端正文 14px/1.5,**不截断**(用户拍定);桌面维持 3 行 clamp。
- 不引 UI 框架、不引 Pinia:状态用模块级单例(先例:useTagMode、ToastHost)。
- localStorage 读写一律 try/catch(无痕模式不炸,先例:useTagMode.ts)。
- 主题令牌色值(逐字使用):亮色 `--bg #f6f6f8`(现值全套不动);暗色 `--bg #15151a --fg #ececf1 --muted #9a9aa5 --border #2d2d36 --accent #6c9bff --accent-fg #10131a --chip-bg #26262e --danger #ff6b6b --panel #1c1c22 --shadow 0 1px 2px rgba(0,0,0,0.45)`;AMOLED 覆盖 `--bg #000000 --panel #0e0e12 --chip-bg #1a1a20 --border #26262c --shadow 0 1px 2px rgba(0,0,0,0.6)`,其余同暗色。
- theme-color meta 色:`light #f6f6f8 / dark #15151a / amoled #000000`。
- UI 文案中文;commit 用 Angular 规范中文(先例:`build: .NET SDK 钉到 11.0.1xx…`)。
- **本机跑闸门的环境变量**(SDK 11 已钉,但机器有死 NuGet 源与字符设备占位文件,见仓库记忆):`RestoreConfigFile=$TMPDIR/nuget.config`(临时 configfile,只含 nuget.org + aelrova-local)与 `EnableSourceControlManagerQueries=false`。前端命令(vitest/e2e)不需要它们。

## Review Focus

1. **无痕模式 localStorage 抛异常** → 切主题不得崩溃、属性照常生效 → Task 1 的 `useTheme.spec.ts`(try/catch 路径)。
2. **手改过的非法存储值**(如 `purple`)→ 回落 `system`,html 上不设 `data-theme` → Task 1 的 `useTheme.spec.ts`。
3. **按下后手指滑动(滚动)** → 位移 >8px 或 pointercancel 必须取消,不得误弹动作单 → Task 2 的 `useLongPress.spec.ts`。
4. **桌面鼠标按住不动**(pointerType `mouse`)→ 永不触发长按、也不 preventDefault 右键 → Task 2 的 `useLongPress.spec.ts`。
5. **剪贴板写入失败**(权限拒绝)→ 动作单弹「复制失败」提示并关闭,不抛未捕获异常 → Task 3 的 `IdeaActionSheet.spec.ts`。

---

### Task 1: 主题四档(useTheme + theme.css + 首帧脚本 + MoreMenu)

**Files:**
- Create: `web/src/composables/useTheme.ts`、`web/src/composables/useTheme.spec.ts`
- Modify: `web/src/styles/theme.css`、`web/index.html`、`web/src/components/MoreMenu.vue`
- Test: `web/src/composables/useTheme.spec.ts`、`web/e2e/theme.spec.ts`(新)

**Interfaces:**
- Produces(Task 4/5 与 MoreMenu 依赖):
  ```ts
  // composables/useTheme.ts
  export type ThemeSetting = 'system' | 'light' | 'dark' | 'amoled';
  export const THEME_STORAGE_KEY = 'idea.theme';
  export const THEME_META_COLORS: Record<Exclude<ThemeSetting, 'system'>, string> = {
    light: '#f6f6f8', dark: '#15151a', amoled: '#000000',
  };
  export function useTheme(): {
    theme: Ref<ThemeSetting>;            // 当前「选择」,模块级单例
    setTheme: (t: ThemeSetting) => void;
  };
  ```

- [ ] **Step 1: 写失败的 `useTheme.spec.ts`**

断言集(jsdom,`localStorage` 可用;meta 断言用 `document.querySelectorAll('meta[name="theme-color"]')`):
1. 初始 `theme.value === 'system'`,html 无 `data-theme`;
2. `setTheme('amoled')` → localStorage 写入 `'amoled'`、`html[data-theme='amoled']`、meta 无 `media` 且 content `'#000000'`;
3. `setTheme('system')` → `data-theme` 被移除、恢复两条带 media 的 meta(light `#f6f6f8` / dark `#15151a`);
4. 预置 `localStorage['idea.theme'] = 'purple'` 后调用 `useTheme()` → `theme.value === 'system'`、无 `data-theme`;
5. 用 `vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })` 调 `setTheme('dark')` → 不抛异常,`data-theme='dark'` 照常设置。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/composables/useTheme.spec.ts`
Expected: FAIL(模块不存在)

- [ ] **Step 3: 实现 `useTheme.ts`**

骨架照 `useTagMode.ts`(模块级单例 ref + try/catch 读写)。`setTheme` 行为:`'system'` → 移除 html 的 `data-theme` 并恢复两条带 `media` 的 theme-color meta;手动档 → 设 `document.documentElement.dataset.theme` 并把所有 theme-color meta 去掉 `media`、content 设为 `THEME_META_COLORS[t]`;meta 不存在时创建(保证 jsdom 与真浏览器都成立)。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/composables/useTheme.spec.ts`
Expected: PASS(5 条)

- [ ] **Step 5: 重构 `theme.css` 为四档**

文件头注释重写(推翻「不提供手动切换开关」的旧决定,注明日期与原因)。结构:`:root` 亮色现值不动;`@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) { 现暗色块原样,仅加 :not } }`;`:root[data-theme='dark'], :root[data-theme='amoled'] { 与媒体查询同一套暗色值(重复可接受,注释说明三处同步改) }`;`:root[data-theme='amoled'] { AMOLED 覆盖值(Global Constraints 里逐字) }`。

- [ ] **Step 6: `index.html` 首帧脚本**

在两条 theme-color meta 之后(`</title>` 之前)插入内联 `<script>`:读 `THEME_STORAGE_KEY`(键名 `'idea.theme'` 硬编码,注释与 `useTheme.ts` 的 `THEME_META_COLORS` 互指「改一处改两处」);值是 light/dark/amoled 时设 `data-theme` 并按同一映射改 meta;整段 try/catch。顺带把 meta 上方的旧注释改为四档描述。

- [ ] **Step 7: MoreMenu 加主题区**

现有三个导航项之后加分隔线 + 「主题」小标题 + 四个互斥项(`跟随系统/浅色/深色/AMOLED`,当前项前缀 `✓`)。组件内直接 `useTheme()`(先例:HomePage 直接用 useTagMode);点击只调 `setTheme`,**不收起面板**(useDropdown 本来就只管点外部/Esc,不要加收起逻辑)。沿用 32px 触摸目标的 ≤767px 规则。

- [ ] **Step 8: e2e `theme.spec.ts`**

仿 `layout.spec.ts` 的夹具用法(`({ page, seed })`):打开 `/` → 点 `aria-label="更多"` → 点 `AMOLED` → 断言 `html` 有 `data-theme='amoled'` 且 `getComputedStyle(document.documentElement).backgroundColor === 'rgb(0, 0, 0)'` → `page.reload()` 后 `data-theme` 仍在。再一条:切「跟随系统」后 `data-theme` 消失。

- [ ] **Step 9: 跑单测 + e2e**

Run: `cd web && npm test && npm run e2e -- e2e/theme.spec.ts`
Expected: 全 PASS(e2e 自起服务)

- [ ] **Step 10: Commit**

```bash
git add web/src/composables/useTheme.ts web/src/composables/useTheme.spec.ts \
  web/src/styles/theme.css web/index.html web/src/components/MoreMenu.vue web/e2e/theme.spec.ts
git commit -m "feat(web): 手动主题四档(跟随系统/浅色/深色/AMOLED)"
```

### Task 2: useLongPress 组合式

**Files:**
- Create: `web/src/composables/useLongPress.ts`、`web/src/composables/useLongPress.spec.ts`

**Interfaces:**
- Produces(Task 4 依赖):
  ```ts
  export interface LongPressOptions {
    onLongPress: () => void;
    delayMs?: number;         // 默认 450
    moveThresholdPx?: number; // 默认 8
  }
  // 返回值直接 v-bind 到元素上:
  export type LongPressHandlers = {
    onPointerdown: (e: PointerEvent) => void;
    onPointermove: (e: PointerEvent) => void;
    onPointerup: (e: PointerEvent) => void;
    onPointercancel: (e: PointerEvent) => void;
    onPointerleave: (e: PointerEvent) => void;
    onContextmenu: (e: MouseEvent) => void;
  };
  export function useLongPress(options: LongPressOptions): LongPressHandlers;
  ```

- [ ] **Step 1: 写失败的 `useLongPress.spec.ts`**

不依赖 DOM trigger(jsdom 无 PointerEvent 构造器),直接调用返回的 handlers;事件对象用普通对象断言转型(`{ pointerType: 'touch', clientX, clientY, preventDefault: vi.fn() } as PointerEvent`);`vi.useFakeTimers()`。断言集:
1. touch 按下 450ms 后 `onLongPress` 恰好调用一次;
2. 按下后位移超过 8px(分多次 pointermove 累计)→ 不触发;
3. `pointercancel` / `pointerup` / `pointerleave` → 不触发;
4. `pointerType: 'mouse'` 按住 1s → 不触发;
5. 触发后到抬起前不重复触发;`onContextmenu` 在 touch 下 `preventDefault` 被调、mouse 下不调;
6. `delayMs`/`moveThresholdPx` 可覆盖(如 100ms)。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/composables/useLongPress.spec.ts`
Expected: FAIL(模块不存在)

- [ ] **Step 3: 实现 `useLongPress.ts`**

闭包状态:计时器 id、起点坐标、已触发标志。pointerdown(touch/pen)记起点、起计时器;move 累计位移超阈值清计时器;up/leave/cancel 清;触发后置已触发标志到抬起为止,并尽力触觉反馈 `try { navigator.vibrate?.(10) } catch {}`。`onContextmenu` 仅 touch/pen `preventDefault`(压 iOS/Android 系统菜单)。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/composables/useLongPress.spec.ts`
Expected: PASS(6 条)

- [ ] **Step 5: Commit**

```bash
git add web/src/composables/useLongPress.ts web/src/composables/useLongPress.spec.ts
git commit -m "feat(web): useLongPress 长按组合式(触屏限定、滚动取消)"
```

### Task 3: IdeaActionSheet 底部动作单

**Files:**
- Create: `web/src/components/IdeaActionSheet.vue`、`web/src/components/IdeaActionSheet.spec.ts`

**Interfaces:**
- Consumes: `Idea` 类型(`api/types.ts`,字段 `id/content/done/tags`);`showToast(message, kind)`(`components/ToastHost.vue` 导出)。
- Produces(Task 4 依赖):
  ```ts
  props: { open: boolean; idea: Idea | null }
  emits: {
    close: [];
    'toggle-done': [id: string];
    'edit-tags': [id: string];
    remove: [id: string];   // 直接软删,无二次确认(设计稿拍定点 3)
  }
  ```

- [ ] **Step 1: 写失败的 `IdeaActionSheet.spec.ts`**

挂载(Mount,jsdom):断言集:
1. `open=false` 或 `idea=null` 时不渲染任何内容;
2. 打开时四个动作项文案正确:`idea.done=false` 时首项是「标记完成」、`done=true` 时是「取消完成」;`复制正文`;`🏷 编辑标签`;`🗑 删除`;
3. 点「标记完成」→ `emitted('toggle-done')` 带该 id 且面板关掉(emits `close`);
4. 点「🗑 删除」→ `emitted('remove')` 带该 id;
5. 点遮罩 / Esc → `emitted('close')`;
6. 复制成功:stub `navigator.clipboard.writeText` resolve → `emitted('close')`;
7. 复制失败:writeText reject → 页面上出现「复制失败」提示(mock `showToast` 或断言 Toast 状态)、无未捕获异常、面板关闭。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/components/IdeaActionSheet.spec.ts`
Expected: FAIL(组件不存在)

- [ ] **Step 3: 实现 `IdeaActionSheet.vue`**

`<Teleport to="body">` + `v-if="open && idea"`;结构:遮罩(点击 `close`)+ 底部面板(`role="dialog"` `aria-modal` `aria-label="条目操作"`,打开时 `nextTick` 聚焦面板,面板 `@keydown.esc` → close);面板底 `padding-bottom: env(safe-area-inset-bottom)`;动作项 `min-height: 44px`;令牌只用 `--panel/--border/--fg/--danger`;出入场动画写上即可(全局 `prefers-reduced-motion` 规则会兜住)。复制:`navigator.clipboard.writeText(idea.content)`,成功 `showToast('已复制')` 后 close,失败 `showToast('复制失败', 'error')` 后 close(Review Focus 5)。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd web && npx vitest run src/components/IdeaActionSheet.spec.ts`
Expected: PASS(7 条)

- [ ] **Step 5: Commit**

```bash
git add web/src/components/IdeaActionSheet.vue web/src/components/IdeaActionSheet.spec.ts
git commit -m "feat(web): 条目长按动作单(完成/复制/标签/删除)"
```

### Task 4: MessageItem 移动端形态(行化 + 接动作单)

**Files:**
- Modify: `web/src/components/MessageItem.vue`、`web/src/components/MessageItem.spec.ts`

**Interfaces:**
- Consumes: Task 2 的 `useLongPress`(签名见其 Produces)、Task 3 的 `IdeaActionSheet`(props/emits 见其 Produces)、`showToast`。
- Produces: 无新对外接口(emits 集合不变:`toggle-select/toggle-done/delete`)。

- [ ] **Step 1: 更新 `MessageItem.spec.ts`(先写失败断言)**

新增/调整断言:
1. meta 行同时渲染:桌面完成按钮(`.meta__done`)与移动端完成圆点(`.meta__done-dot`,纯 span)——jsdom 不跑媒体查询,两个都在 DOM,可见性归 e2e;
2. `idea.tags.length > 2` 时存在 `+N` 徽标(`.chip--more`,文本 `+1`/`+2`…);
3. 存在「更多操作」触发钮(`.meta__more`,`aria-haspopup='true'`),点击它弹出动作单;
4. 长按路径:取 `useLongPress` 的 handlers(mock 模块或直接触发 `article.trigger('pointerdown', …)` 后 `vi.advanceTimersByTime(450)`)→ 动作单出现;点「🗑 删除」→ `emitted('delete')` 带该 id 且出现「已进回收站」提示(mock `showToast`);
5. 动作单「🏷 编辑标签」→ 本组件的 TagEditor 展开(`.idea__tag-editor` 存在)且动作单关闭。

现有断言随 DOM 变化同步修正(比如原来数 meta 行子元素个数的),**桌面行为的既有断言一律不许删**。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd web && npx vitest run src/components/MessageItem.spec.ts`
Expected: FAIL(新断言不满足)

- [ ] **Step 3: 实现 MessageItem 的模板与脚本**

脚本:`import { useLongPress } …`、`import IdeaActionSheet …`、`import { showToast } from './ToastHost.vue'`;`const sheetOpen = ref(false)`;`const longPressHandlers = useLongPress({ onLongPress: () => { sheetOpen.value = true; } })`;动作单处理器:`toggle-done` → `emit('toggle-done', props.idea.id)` 并关;`edit-tags` → 复用本组件的 `tagEditing` 置 true 并关;`remove` → `emit('delete', props.idea.id)` + `showToast('已进回收站')` 并关。`<article>` 上 `v-bind="longPressHandlers"`;模板尾部挂 `<IdeaActionSheet :open="sheetOpen" :idea="idea" … />`。
模板:meta 行加 `.meta__done-dot`(span,`aria-hidden`)、`.chip--more` 徽标(`v-if="idea.tags.length > 2"`,文本 `+{{ idea.tags.length - 2 }}`)、`.meta__more` 触发钮(`aria-label="更多操作"` `aria-haspopup="true"` `:aria-pressed="idea.done"`——完成态语义随键盘路径走,点击开动作单;仓库原则:隐藏控件不得是唯一入口)。

- [ ] **Step 4: 重写 ≤767px 样式块**

`.idea`:去 `border/radius/background/box-shadow`(透明行),`padding: 8px 0`,`border-bottom: 1px solid var(--border)`,`scroll-margin-top` 保留;`.idea--selected { background: var(--chip-bg) }`;`.highlight` 动画改为 `chip-bg → transparent`;正文 `.body { font-size: 14px; line-height: 1.5; -webkit-line-clamp: none; overflow: visible }`(去掉 clamp);整行 `user-select: none; -webkit-touch-callout: none`;meta 行高 ~20px、`font-size: 11px`,可见控件只剩勾选框(保持 32×32 自绘样式);`.meta__done` 按钮与 `🗑🏷`(`.meta__action`)、删除确认条 `.confirm` 在 ≤767px `display: none`;`.meta__done-dot` 显示;`.chip:nth-child(n+3):not(.chip--more) { display: none }`(chips 单行截断),`.chip--more` 仅 ≤767px 显示;`.meta__more`:≤767px `opacity: 0; pointer-events: none` + `min-width/min-height: 32px`,`.idea:focus-within .meta__more { opacity: 1; pointer-events: auto }`,≥768px `display: none`。**≥768px 的样式一行不动。**

- [ ] **Step 5: 跑 MessageItem + 依赖组件的测试**

Run: `cd web && npm test`
Expected: 全 PASS(MessageList 等现有用例不受影响)

- [ ] **Step 6: Commit**

```bash
git add web/src/components/MessageItem.vue web/src/components/MessageItem.spec.ts
git commit -m "feat(web): 移动端条目行化——去卡片盒、薄 meta 行、长按动作单"
```

### Task 5: 列表间距 + e2e 更新 + 文档 + 全量闸门

**Files:**
- Modify: `web/src/components/MessageList.vue`、`web/e2e/layout.spec.ts`、`web/e2e/ideas.spec.ts`(如移动断言受影响)、`web/README.md`(目录结构清单:useTheme/useLongPress/IdeaActionSheet)

**Interfaces:**
- Consumes: Task 1-4 全部产物(纯样式与 e2e,不新增接口)。
- 说明:`.home__content` 已给 12px 侧距(设计稿「列表容器再加侧距」一条按现状修正:不加)。

- [ ] **Step 1: MessageList ≤767px 间距**

现有 ≤767px 块里 `.row { grid-template-columns: 1fr }` 保留,另加 `.list { gap: 0 } .row { gap: 0 }`(分隔线由条目 border-bottom 承担);≥768px 不动。

- [ ] **Step 2: 更新 e2e**

`layout.spec.ts`:375px 视口的 keyElements 清单与可见性断言随新 DOM 更新(移动端可见的是 `.meta__done-dot` 与勾选框,`.meta__action`/确认条不可见;桌面视口的既有断言一律不改);截图基线按新形态重录。新建 `web/e2e/mobile-actions.spec.ts`:`test.use({ viewport: { width: 375, height: 667 } })`,流程:seed 后 `dispatchEvent('pointerdown', { pointerType: 'touch' })` → 等 600ms → 断言动作单(`[role="dialog"]`)可见 → 点「🗑 删除」→ 该 `.idea` 消失且出现「已进回收站」;再一条:长按前先滑动(`pointerdown` 后立刻带位移的 `pointermove`/`pointerup`)→ 动作单**不**出现;再一条:Tab 聚焦 `.meta__more` 后回车 → 动作单出现(键盘路径)。

- [ ] **Step 3: 跑前端全套**

Run: `cd web && npm test && npm run e2e`
Expected: 全 PASS(含桌面用例——它们绿了才是「桌面零变化」的证据之一;截图人工并排对比留给用户)

- [ ] **Step 4: 全量闸门**

Run: `RestoreConfigFile="$TMPDIR/nuget.config" EnableSourceControlManagerQueries=false bash verify.sh`
Expected: 八步全过

- [ ] **Step 5: Commit**

```bash
git add web/src/components/MessageList.vue web/e2e/layout.spec.ts web/e2e/mobile-actions.spec.ts web/e2e/ideas.spec.ts web/README.md
git commit -m "feat(web): 移动端列表行化收尾——间距、e2e、文档"
```
