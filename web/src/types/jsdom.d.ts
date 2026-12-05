/*
 * jsdom 这个包**没带类型声明**(@types/jsdom 不在 devDependencies 里,
 * 为单测里的一次 `new JSDOM` 引入一个新依赖不值当),TS 对它的导入
 * 会报 TS7016。这里只声明用到的面;哪天用得深了再装 @types/jsdom。
 *
 * 为什么单测要 new JSDOM:见 composables/useTheme.spec.ts 的 beforeEach ——
 * 裸的 `localStorage` 落在 Node 自带的全局访问器上(返回 undefined),
 * jsdom 那份真身被挡住,只能自己开一个 JSDOM 拿真的 Storage。
 */

declare module 'jsdom' {
  /** 够用就行:构造参数只要 url(localStorage 需要 non-opaque origin)。 */
  export interface JSDOMOptions {
    url?: string;
  }

  export class JSDOM {
    constructor(html?: string, options?: JSDOMOptions);
    window: Window & {
      localStorage: Storage;
      /** jsdom 每个窗口自带配套的 Storage 类(useTheme.spec 靠它对准原型)。 */
      Storage: typeof Storage;
    };
  }
}
