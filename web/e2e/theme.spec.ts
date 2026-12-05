/**
 * 主题四档的端到端用例(单元层管不着的两件事):
 *
 * 1. 点菜单切档后,AMOLED 的纯黑是**真的生效了**(计算样式量到的背景是黑,
 *    不只是 data-theme 属性挂上了 —— CSS 四档没接对的话属性在、色不在);
 * 2. 刷新后选择还在(首帧脚本把 localStorage 里的选择抄回 DOM,不丢档)。
 *
 * 「跟随系统」那档单独一条:它要把 data-theme **摘掉**,交回 CSS 媒体查询。
 *
 * ⚠️ 用例之间互不依赖:夹具在 beforeEach 里复位(见 fixtures.ts),
 * 且 Playwright 每条用例都是全新的浏览器 context,localStorage 互不串味。
 */
import { test, expect } from './fixtures';

/** 打开主页并展开 ⋯ 菜单(主题区的唯一入口)。 */
async function openMoreMenu(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/');
  // 等应用真的挂载完(Vue 挂载是异步的,只等 load 事件可能菜单还没渲染)。
  await expect(page.getByRole('button', { name: '更多' })).toBeVisible();
  await page.getByRole('button', { name: '更多' }).click();
  await expect(page.getByRole('button', { name: 'AMOLED' })).toBeVisible();
}

test.describe('主题设置', () => {
  test('切 AMOLED:背景变纯黑,刷新后保持', async ({ page, seed }) => {
    // 种一条想法:等它出现才算页面就绪,顺带确认菜单在真实列表页上可用。
    await seed.idea('主题探测想法');

    await openMoreMenu(page);
    await page.getByRole('button', { name: 'AMOLED' }).click();

    // 属性挂上了……
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'amoled');
    // ……而且 CSS 四档真的接对了:计算样式的背景是纯黑(rgb(0, 0, 0))。
    // ⚠️ 量 **body** 而不是 html:base.css 把 `background: var(--bg)` 画在 body 上,
    // html 自己是透明的(rgba(0,0,0,0))—— body 的背景会传播到画布,那是渲染层的
    // 事,计算样式量 html 量不到它。
    expect(
      await page.evaluate(() => getComputedStyle(document.body).backgroundColor),
    ).toBe('rgb(0, 0, 0)');

    // 刷新后首帧脚本把选择抄回 DOM:不丢档(也意味着没闪错色 ——
    // 属性在首帧脚本里就被设置,不是等 Vue 挂载)。
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'amoled');
  });

  test('切回「跟随系统」:data-theme 消失', async ({ page, seed }) => {
    await seed.idea('主题探测想法');

    // 先切到 AMOLED(否则「消失」是空转的:本来就没有)。
    await openMoreMenu(page);
    await page.getByRole('button', { name: 'AMOLED' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'amoled');

    // 面板不收起(点主题项不打断预览):直接点「跟随系统」。
    await page.getByRole('button', { name: '跟随系统' }).click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  });
});
