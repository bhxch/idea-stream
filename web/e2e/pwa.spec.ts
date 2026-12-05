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

  // sw.js / manifest 必须可即时再验证(no-cache = 可缓存但先问服务器):
  // 静态中间件默认只发 ETag/Last-Modified,浏览器启发式缓存(约 Last-Modified
  // 时龄的 10%)会让「发新版 → onNeedRefresh」这条更新链路拖上几天才生效。
  expect((await request.get('/sw.js')).headers()['cache-control']).toBe('no-cache');
  expect((await request.get('/manifest.webmanifest')).headers()['cache-control']).toBe('no-cache');

  // precache 清单里要有 manifest(generateSW 会自动收,globPatterns 里并不含
  // webmanifest)—— 离线二次访问时安装态才完整。这条防将来改 globPatterns
  // 或升级插件时把它弄丢,离线时才暴露。
  const swSource = await (await request.get('/sw.js')).text();
  expect(swSource).toContain('manifest.webmanifest');
});

test('PWA:SW 活动下 /api/health 仍返回实时 JSON(不被 navigateFallback 拦成 HTML)', async ({ page }) => {
  await page.goto('/');
  // 等 SW 走到 activated。context 的 serviceworker 事件在**注册**时就触发,
  // 那之前导航不会交给 SW 处理,denylist 缺了也测不出来;serviceWorker.ready
  // resolve 时 worker 已 active,此后新发起的导航会被 SW 拦截判定。
  await page.evaluate(() => navigator.serviceWorker.ready);

  // 两个坑让这条用例必须写成「导航」:
  // 1. workbox 的 NavigationRoute 只拦 request.mode === 'navigate' 的请求,
  //    APIRequestContext(Node 直发,不经浏览器)根本测不到兜底;
  // 2. prompt 模式不 clients.claim,首访页面不被接管 —— 靠 ready 后的**新导航**
  //    走 SW:denylist 在 → 放行到网络拿 JSON;
  //    denylist 缺失 → 命中 NavigationRoute 返回 index.html,text/html,立刻红。
  const res = await page.goto('/api/health');
  expect(res?.status()).toBe(200);
  expect(res?.headers()['content-type']).toContain('application/json');
  expect((await res?.json())?.status).toBe('ok');
});
