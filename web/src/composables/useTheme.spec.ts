import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY } from './useTheme';

/**
 * useTheme 是模块级单例:一次会话只在**首次** useTheme() 时读一次存储,
 * 之后的调用直接复用内存态。每条用例都必须拿到「没初始化过」的干净单例
 * —— 否则后跑的用例复用前一条的内存态,「读存储」的分支根本不会执行
 * (比如「存了非法值回落 system」那条,存储写在调用之前,不重读就断言空转)。
 * 所以每条用例先 resetModules 再动态 import,拿一份全新的模块状态。
 */
async function freshTheme() {
  const { useTheme } = await import('./useTheme');
  return useTheme();
}

describe('useTheme', () => {
  beforeEach(() => {
    // 单例状态随模块走:清掉模块注册表,上面的动态 import 才能拿到新的一份。
    vi.resetModules();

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

  it('初始(没存过)回落 system,html 上没有 data-theme', async () => {
    const { theme } = await freshTheme();

    expect(theme.value).toBe('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it("setTheme('amoled'):写入 localStorage、设 data-theme、meta 收成无 media 的单色", async () => {
    const { setTheme } = await freshTheme();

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

  it("setTheme('system'):移除 data-theme,meta 恢复两条带 media 的", async () => {
    const { setTheme } = await freshTheme();

    setTheme('system');

    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    const metas = Array.from(document.querySelectorAll('meta[name="theme-color"]'));
    expect(metas).toHaveLength(2);
    expect(metas[0].getAttribute('media')).toBe('(prefers-color-scheme: light)');
    expect(metas[0].getAttribute('content')).toBe('#f6f6f8');
    expect(metas[1].getAttribute('media')).toBe('(prefers-color-scheme: dark)');
    expect(metas[1].getAttribute('content')).toBe('#15151a');
  });

  it('存了非法值(purple):回落 system,html 上不设 data-theme', async () => {
    globalThis.localStorage.setItem(THEME_STORAGE_KEY, 'purple');

    const { theme } = await freshTheme();

    expect(theme.value).toBe('system');
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('localStorage 写不进去(配额满):不抛异常,data-theme 照常设置', async () => {
    const { setTheme } = await freshTheme();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });

    expect(() => setTheme('dark')).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('存储写失败后再调 useTheme():不重读存储,主题不弹回(单例一次会话只读一次)', async () => {
    const first = await freshTheme();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    first.setTheme('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    // 组件重挂载(如回到 HomePage)会再调一次 useTheme():若每次调用都重读,
    // 存储里没有 dark(写失败了),主题就被静默弹回 system —— 用户刚切的档丢了。
    // 单例口径下内存态是一次会话内的权威,重挂载不得改写它。
    const second = await freshTheme();
    expect(second.theme.value).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });
});
