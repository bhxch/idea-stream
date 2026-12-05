import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY, useTheme } from './useTheme';

describe('useTheme', () => {
  beforeEach(() => {
    // ⚠️ 裸的 `localStorage` 在这个环境里**不是** jsdom 的:Node(22+)自己也定义了
    // 一个全局 `localStorage` 访问器(实验性 webstorage,没开 flag 时返回 undefined),
    // vitest 填充全局时会跳过已有的键 —— jsdom 那份真身就被它挡住了。
    // 所以这里新建一个 JSDOM,把它的真 localStorage 连同**配套的 Storage 类**
    // 一起 stub 上去:两条用例开始前都是空的,互不串味;
    // 而且实与类是同一个原型,quota 那条用例里的
    // `vi.spyOn(Storage.prototype, 'setItem')` 才真的拦得住写入。
    const dom = new JSDOM('', { url: 'http://localhost:3000/' });
    vi.stubGlobal('localStorage', dom.window.localStorage);
    vi.stubGlobal('Storage', dom.window.Storage);

    // jsdom 的 document 也是**文件内共享**的单例:上一条用例挂上的 data-theme、
    // 改过的 meta 会漏进下一条 —— 每条用例开始前擦干净,用例之间互不依赖。
    delete document.documentElement.dataset.theme;
    document.head
      .querySelectorAll('meta[name="theme-color"]')
      .forEach((meta) => meta.remove());
  });

  afterEach(() => {
    // Storage.prototype 上的 spy 与 stub 的 localStorage/Storage 不能漏到别的用例里去。
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('初始(没存过)回落 system,html 上没有 data-theme', () => {
    const { theme } = useTheme();

    expect(theme.value).toBe('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it("setTheme('amoled'):写入 localStorage、设 data-theme、meta 收成无 media 的单色", () => {
    const { setTheme } = useTheme();

    setTheme('amoled');

    expect(globalThis.localStorage.getItem(THEME_STORAGE_KEY)).toBe('amoled');
    expect(document.documentElement.getAttribute('data-theme')).toBe('amoled');
    const metas = document.querySelectorAll('meta[name="theme-color"]');
    // 一个 meta 都没有 = 没改成,断言在空转 —— 那不算通过。
    expect(metas.length).toBeGreaterThan(0);
    metas.forEach((meta) => {
      // 手动档下地址栏颜色是定死的:不能再带 media 让系统挑。
      expect(meta.hasAttribute('media')).toBe(false);
      expect(meta.getAttribute('content')).toBe('#000000');
    });
  });

  it("setTheme('system'):移除 data-theme,meta 恢复两条带 media 的", () => {
    const { setTheme } = useTheme();

    setTheme('system');

    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    const metas = Array.from(document.querySelectorAll('meta[name="theme-color"]'));
    expect(metas).toHaveLength(2);
    expect(metas[0].getAttribute('media')).toBe('(prefers-color-scheme: light)');
    expect(metas[0].getAttribute('content')).toBe('#f6f6f8');
    expect(metas[1].getAttribute('media')).toBe('(prefers-color-scheme: dark)');
    expect(metas[1].getAttribute('content')).toBe('#15151a');
  });

  it('存了非法值(purple):回落 system,html 上不设 data-theme', () => {
    globalThis.localStorage.setItem(THEME_STORAGE_KEY, 'purple');

    const { theme } = useTheme();

    expect(theme.value).toBe('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('localStorage 写不进去(配额满):不抛异常,data-theme 照常设置', () => {
    const { setTheme } = useTheme();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });

    expect(() => setTheme('dark')).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });
});
