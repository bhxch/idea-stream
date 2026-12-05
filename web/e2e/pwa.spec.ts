/**
 * PWA:service worker 注册、manifest 与图标可达、/api 不被导航兜底拦截。
 *
 * 产物由 start-server.sh 每轮 npm run build 出来,e2e 打的是真实生产产物。
 */
import { test, expect } from './fixtures';

test('PWA:SW 注册成功,manifest 与 4 个图标可达', async ({ page, request }) => {
  // Playwright 每个 test 全新 context,SW 必然重新注册 —— 事件监听要在
  // goto 之前挂上,不然注册发生在监听之前就永远等不到。
  const swReady = page.context().waitForEvent('serviceworker');
  await page.goto('/');
  const worker = await swReady;
  expect(worker.url()).toMatch(/\/sw\.js$/);

  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.status()).toBe(200);
  const body = await manifest.json();
  expect(body.name).toBe('Idea 想法流');
  expect(body.display).toBe('standalone');
  expect(body.icons).toHaveLength(4);
  for (const icon of body.icons) {
    const res = await request.get(icon.src);
    expect(res.status()).toBe(200);
  }
});

test('PWA:SW 活动下 /api/health 仍返回实时 JSON(不被 navigateFallback 拦成 HTML)', async ({ page, request }) => {
  const swReady = page.context().waitForEvent('serviceworker');
  await page.goto('/');
  await swReady;

  const health = await request.get('/api/health');
  expect(health.status()).toBe(200);
  expect((await health.json()).status).toBe('ok');
});
