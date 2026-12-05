/**
 * 窄屏长按动作单的三条用户流程（Task 5）：
 *
 * 1. 长按条目呼出动作单 → 点「🗑 删除」→ 条目消失、toast「已进回收站」；
 * 2. 按住后带位移滑动 = 滚动手势 → 长按取消，动作单**不**出现
 *    （列表是拿来滚的，误弹一张全屏动作单比少弹一次糟得多）；
 * 3. 键盘路径：聚焦「更多操作」触发钮回车 → 动作单出现
 *    （隐藏控件不得是某操作的唯一入口，长按不能是打开它的唯一方式）；
 * 4. 长按起点落在标签 chips 上 → 动作单**不**出现 —— chips 放开了文本选择
 *    （与电脑版一致，长按标签归系统的选中/复制），长按手势只管行内其它区域。
 *
 * ⚠️ 手势用 `dispatchEvent` 合成 PointerEvent（带 `pointerType: 'touch'`）：
 * `useLongPress` 只认 touch/pen，合成鼠标长按（默认 pointerType）不会触发。
 * 桌面视口 + 鼠标的长按不弹单是**设计**，不是缺陷。
 *
 * ⚠️ 用例之间互不依赖：夹具在 beforeEach 里复位（见 fixtures.ts）。
 */
import { test, expect } from './fixtures';

/** 手机视口：窄屏交互的全部用例都在 375×667 下跑。 */
const MOBILE_VIEWPORT = { width: 375, height: 667 };

test.use({ viewport: MOBILE_VIEWPORT });

/** 动作单面板（Teleport 到 body，role="dialog"）。 */
function sheetOf(page: import('@playwright/test').Page) {
  return page.locator('[role="dialog"]');
}

/**
 * 合成一次触屏指针事件序列。
 *
 * 坐标用真实一点的值（起点落在条目中部），位移的用例从这里量 ——
 * `useLongPress` 判滚动看的是离起点的直线距离。
 */
async function touch(
  locator: import('@playwright/test').Locator,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  point: { x: number; y: number },
): Promise<void> {
  await locator.dispatchEvent(type, {
    pointerType: 'touch',
    pointerId: 1,
    isPrimary: true,
    clientX: point.x,
    clientY: point.y,
  });
}

test('长按条目呼出动作单：删除后条目消失并提示「已进回收站」', async ({
  page,
  seed,
  api,
}) => {
  const idea = await seed.idea('长按删除探测想法');
  await page.goto('/');
  const item = page.locator(`article[data-idea-id="${idea.id}"]`);
  await expect(item, '种子想法没出现在列表里').toBeVisible();

  // 按住不松：450ms 后长按成立，动作单滑入（这里等 700ms 留足余量）。
  await touch(item, 'pointerdown', { x: 180, y: 300 });
  await page.waitForTimeout(700);
  const sheet = sheetOf(page);
  await expect(sheet, '长按后动作单没有出现').toBeVisible();

  await sheet.getByRole('button', { name: '🗑 删除' }).click();

  // 动作单是「点完即走」的一次性菜单：动作落地后收走（出场动画 200ms，重试等它）。
  await expect(sheet, '删除后动作单没收走').toHaveCount(0);
  // 条目从列表消失（软删）。
  await expect(item, '删除后条目还在列表里').toHaveCount(0);
  // 提示一声就够：删除可逆（回收站可捞回），窄屏不摆二次确认条。
  await expect(
    page.getByRole('status'),
    '删除后没有看到「已进回收站」的提示',
  ).toContainText('已进回收站');
  // 软删不是凭空消失：条目真的进了回收站。
  const trash = await api.listTrash();
  expect(
    trash.some((entry) => entry.kind === 'idea' && entry.idea?.id === idea.id),
    '删除的想法没进回收站',
  ).toBe(true);
});

test('按住后滑动（位移超阈值）：动作单不出现，长按被当滚动手势取消', async ({
  page,
  seed,
}) => {
  const idea = await seed.idea('滑动取消探测想法');
  await page.goto('/');
  const item = page.locator(`article[data-idea-id="${idea.id}"]`);
  await expect(item, '种子想法没出现在列表里').toBeVisible();

  // down → 立刻带 >8px 位移的 move → up：这是滚动，不是长按。
  await touch(item, 'pointerdown', { x: 180, y: 300 });
  await touch(item, 'pointermove', { x: 180, y: 360 });
  await touch(item, 'pointerup', { x: 180, y: 360 });

  // 长按的 450ms 早就过了：动作单没出现才算对。
  await page.waitForTimeout(700);
  await expect(
    sheetOf(page),
    '滑动之后动作单还是弹出来了（滚动手势没取消长按）',
  ).toHaveCount(0);

  // 对照组：同一条目真长按，动作单能出现 —— 证明上一条断言不是空转的
  //（若是环境坏了（事件没送达），这条会红，而不是滑动用例「假绿」）。
  await touch(item, 'pointerdown', { x: 180, y: 300 });
  await page.waitForTimeout(700);
  await expect(sheetOf(page), '对照组：长按没能呼出动作单').toBeVisible();
});

test('键盘路径：聚焦「更多操作」钮回车，动作单出现', async ({ page, seed }) => {
  const idea = await seed.idea('键盘路径探测想法');
  await page.goto('/');
  const item = page.locator(`article[data-idea-id="${idea.id}"]`);
  await expect(item, '种子想法没出现在列表里').toBeVisible();

  const more = item.locator('.meta__more');
  await more.focus();

  // 焦点进了条目 → :focus-within → 触发钮显形（平时 opacity: 0）。
  await expect
    .poll(
      () => more.evaluate((el) => Number(getComputedStyle(el).opacity)),
      '聚焦后「更多操作」钮没有显形（隐藏控件不得没法显形）',
    )
    .toBe(1);

  await more.press('Enter');
  await expect(
    sheetOf(page),
    '回车后动作单没有出现（键盘用户进不去动作单）',
  ).toBeVisible();
});

test('长按起点在标签 chips 上：动作单不出现（标签放开文本选择）', async ({
  page,
  seed,
}) => {
  const idea = await seed.idea('标签豁免探测想法', { tags: ['咖啡'] });
  await page.goto('/');
  const item = page.locator(`article[data-idea-id="${idea.id}"]`);
  await expect(item, '种子想法没出现在列表里').toBeVisible();

  // 按住不松，但起点在 chip 里：这里放开了文本选择（与电脑版一致），
  // 长按归系统的选中/复制，动作单必须让路。
  const chip = item.locator('.meta__tags .chip').first();
  await chip.dispatchEvent('pointerdown', {
    pointerType: 'touch',
    pointerId: 1,
    isPrimary: true,
  });
  await page.waitForTimeout(700);
  await expect(
    sheetOf(page),
    '长按标签弹出了动作单（标签的选择被长按手势抢了）',
  ).toHaveCount(0);

  // 对照组：同行其它区域的长按照常出单 —— 证明上一条断言不是空转的。
  await touch(item, 'pointerdown', { x: 180, y: 300 });
  await page.waitForTimeout(700);
  await expect(sheetOf(page), '对照组：长按没能呼出动作单').toBeVisible();
});
