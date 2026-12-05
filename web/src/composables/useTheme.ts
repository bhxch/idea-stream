import { ref, type Ref } from 'vue';

/**
 * 主题设置的四档取值。
 *
 * `system` 表示跟随系统(prefers-color-scheme),其余三档是手动指定;
 * 默认(没存过偏好)就是 `system`。
 */
export type ThemeSetting = 'system' | 'light' | 'dark' | 'amoled';

/** 主题偏好在 localStorage 里的键(设备本地,不跨设备同步,同 idea.tagMode 的约定)。 */
export const THEME_STORAGE_KEY = 'idea.theme';

/**
 * 各手动档的 theme-color meta 颜色。
 *
 * 移动端浏览器拿 theme-color 画地址栏/状态栏 —— 手动档下页面底色是定死的,
 * meta 也得跟着定死,否则手机状态栏和页面顶上一截对不上(设计的反目标)。
 *
 * ⚠️ `index.html` 的首帧脚本里有一份**逐字相同**的映射(内联脚本 import 不了
 * 这里的常量)—— 改这里的色值必须连那边一起改,两边注释互指。
 */
export const THEME_META_COLORS: Record<Exclude<ThemeSetting, 'system'>, string> = {
  light: '#f6f6f8',
  dark: '#15151a',
  amoled: '#000000',
};

/** 「跟随系统」档应有的两条 theme-color meta:亮/暗各一条,由系统挑一条生效。 */
const SYSTEM_METAS: Array<{ media: string; content: string }> = [
  { media: '(prefers-color-scheme: light)', content: THEME_META_COLORS.light },
  { media: '(prefers-color-scheme: dark)', content: THEME_META_COLORS.dark },
];

/** 读出本地存的主题;没存、存了非法值、localStorage 抛异常都回落 `system`。 */
function readStoredSetting(): ThemeSetting {
  try {
    const saved = globalThis.localStorage?.getItem(THEME_STORAGE_KEY);
    return saved === 'light' || saved === 'dark' || saved === 'amoled' ? saved : 'system';
  } catch {
    // 隐私模式下 localStorage 可能直接抛异常;偏好丢了不影响功能。
    return 'system';
  }
}

/** 写回本地。写失败(配额满、无痕模式)也不能影响功能 —— 主题照样切,只是记不住。 */
function writeStoredSetting(setting: ThemeSetting): void {
  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, setting);
  } catch {
    // 忽略:这次选择没存住,下次进页面会回落 system。
  }
}

/** 新建一条 theme-color meta 挂到 head 上(meta 不存在时兜底,jsdom 与真浏览器都要成立)。 */
function createThemeColorMeta(): HTMLMetaElement {
  const meta = document.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  document.head.appendChild(meta);
  return meta;
}

/** 当前文档里所有 theme-color meta。 */
function themeColorMetas(): HTMLMetaElement[] {
  return Array.from(
    document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'),
  );
}

/**
 * meta 调成「手动档」形态:全部去掉 media、content 统一成本档的颜色
 * (地址栏与页面底色一一对应;一条都没有时先建一条)。
 */
function applyManualMetas(color: string): void {
  const metas = themeColorMetas();
  for (const meta of metas.length > 0 ? metas : [createThemeColorMeta()]) {
    meta.removeAttribute('media');
    meta.setAttribute('content', color);
  }
}

/** meta 恢复成「跟随系统」形态:正好两条,亮/暗各一条、带 media。 */
function applySystemMetas(): void {
  const metas = themeColorMetas();
  // 手动档把两条改成一样之后再切回来条数不会多;这里兜的是异常 DOM,多则删。
  for (const meta of metas.slice(SYSTEM_METAS.length)) {
    meta.remove();
  }
  SYSTEM_METAS.forEach((spec, index) => {
    const meta = metas[index] ?? createThemeColorMeta();
    meta.setAttribute('media', spec.media);
    meta.setAttribute('content', spec.content);
  });
}

/**
 * 把「当前选择」落到 DOM:html 的 data-theme 属性 + theme-color meta。
 *
 * - `system`:移除 data-theme(交回 CSS 的 prefers-color-scheme 管),meta 恢复两条带 media;
 * - 手动档:设 data-theme(CSS 按属性覆盖媒体查询),meta 收成本档单色。
 *
 * 幂等:重复调用结果一致 —— 挂载顺序谁先谁后都不影响最终形态。
 */
function applySetting(setting: ThemeSetting): void {
  if (setting === 'system') {
    delete document.documentElement.dataset.theme;
    applySystemMetas();
  } else {
    document.documentElement.dataset.theme = setting;
    applyManualMetas(THEME_META_COLORS[setting]);
  }
}

/**
 * 模块级单例:所有用这个组合式函数的地方共用同一个选择。
 *
 * 不用 Pinia,状态放模块作用域即可(与 ToastHost / useTagMode 一致)。
 */
const theme = ref<ThemeSetting>('system');

/**
 * 本会话是否已经从 localStorage 读过一次偏好。
 *
 * SPA 内一次会话只读一次,跨刷新以存储为准(刷新即新会话,存储重新生效)。
 */
let initialized = false;

/** 切主题:存到本地,再把属性与 meta 落到 DOM。 */
function setTheme(setting: ThemeSetting): void {
  writeStoredSetting(setting);
  theme.value = setting;
  applySetting(setting);
}

/**
 * 拿到主题选择。
 *
 * 返回的是**共享的** ref:任何一处 `setTheme`,其它地方立刻看到变化。
 * 首次调用读一次 localStorage 并把 DOM 对齐 —— 页面刷新后第一个调它的
 * 组件负责把存储里的选择抄回 DOM,首帧脚本没跑到也不会丢;之后的调用
 * 直接复用内存态,不再重读。
 *
 * 为什么不每次调用都重读:`setTheme` 写存储失败(配额满/无痕模式)时
 * 内存态与存储态就分叉了 —— 重读会把用户刚切的主题静默弹回旧值
 * (组件重挂载就会触发,比如回到 HomePage 时 dark 被弹回 system)。
 * 一次会话内内存才是权威,跨刷新以存储为准。
 *
 * 只在**本页面内**同步:没有监听 `storage` 事件,别的标签页改了主题这里
 * 不会跟着变(单页应用不需要跨标签页同步)。
 */
export function useTheme(): { theme: Ref<ThemeSetting>; setTheme: (setting: ThemeSetting) => void } {
  if (!initialized) {
    theme.value = readStoredSetting();
    applySetting(theme.value);
    initialized = true;
  }
  return { theme, setTheme };
}
