# PWA 可安装支持 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Idea 想法流前端可安装为 PWA:安装图标、独立窗口、app shell 秒开、新版本 prompt 提示;`/api` 一律不缓存。

**Architecture:** vite-plugin-pwa 2.0.0 的 generateSW 模式在 `vite build` 时生成 `sw.js`(precache 全部静态产物)与 `manifest.webmanifest`;新增 `UpdatePrompt.vue` 组件经 `virtual:pwa-register` 接收更新事件并弹右下角提示;e2e 新增 `pwa.spec.ts` 验证注册与 `/api` 不被拦。

**Tech Stack:** Vue 3 + Vite 8 + vite-plugin-pwa 2.0.0(workbox 7)、ImageMagick(`magick`,本机已有)做 SVG 栅格化、Vitest + @vue/test-utils、Playwright。

**Spec:** `docs/superpowers/specs/2026-12-05-pwa-design.md`(计划从 spec 出发,执行者两份都要读)

## Global Constraints

- `registerType: 'prompt'`;**不得**出现静默刷新(spec 反目标)。
- workbox 配置里**不得**设 `skipWaiting: true` 或 `clientsClaim: true`——prompt 语义靠「新 SW 装完不接管,用户点了才切」成立,加了立即接管会让更新中的老页面混用新旧 precache。
- `/api` 不缓存:`navigateFallbackDenylist: [/^\/api\//]`,不写任何 runtimeCaching。
- manifest 固定值:`name: 'Idea 想法流'`、`short_name: '想法流'`、`lang: 'zh-CN'`、`display: 'standalone'`、`start_url: '/'`、`theme_color: '#f6f6f8'`、`background_color: '#f6f6f8'`。
- manifest icons 恰好 4 条:192/512 any + 192/512 maskable,src 为 `/icons/icon-*.png`。
- dev 不启用 SW:不写 `devOptions`(插件默认 dev 禁用)。
- 样式只用 `web/src/styles/theme.css` 既有 CSS 变量(`--panel/--fg/--muted/--border/--accent/--accent-fg/--shadow`),四档主题自动兼容;组件类名 BEM、注释中文,与现有组件一致。
- 图标 PNG 是**源资产**(不是构建产物),要提交;`server/IdeaApp/wwwroot/` 是构建产物目录,不提交。
- 依赖安装:`cd web && npm i -D vite-plugin-pwa`(npm 自动带 peer `workbox-build`/`workbox-window`),版本随 registry(≥2.0.0)。

## Review Focus

1. **`/api` 被 navigateFallback 拦成 HTML**:denylist 漏配时 SW 对 `/api/*` 导航回 index.html,表现为接口拿到 HTML、JSON 解析炸。→ Task 4 第二条 e2e 用例钉住(SW 活动下 `/api/health` 返回 JSON)。
2. **maskable 图标越出 safe zone**:Android 裁圆后主图形缺角。safe zone = 中心 80% 圆(512 图上半径 ~205px)。→ Task 1 的 identify 步骤 + maskable 源里整组图形缩放 0.80 钉住。
3. **无更新时组件误触发刷新**:prompt 语义要求只有 `onNeedRefresh` 回调后用户点「刷新」才调 update。→ Task 3 单测「初始不显示」「忽略后不调 update」钉住。
4. **jsdom/vitest 环境炸在 SW 代码上**:jsdom 没有 serviceWorker。→ Task 3 单测整体 mock `virtual:pwa-register`,不设 navigator 守卫(守卫交给插件实现)。
5. **precache 漏了 `icons/*.png`**:默认 glob 不递归子目录,离线后 manifest 引用的图标 404。→ Task 2 的 build 验证显式设 `globPatterns: ['**/*.{js,css,html,svg,png,woff2}']` 并断言 manifest.icons 与 wwwroot 文件一一对应。

---

### Task 1: 图标资产(手绘 SVG + 栅格化)

**Files:**
- Create: `web/public/icons/icon.svg`(any 图标源)
- Create: `web/public/icons/icon-maskable.svg`(maskable 源,全出血方底)
- Create: `web/public/favicon.svg`(与 icon.svg 同内容,复制)
- Create(生成): `web/public/icons/icon-192.png`、`icon-512.png`、`icon-maskable-192.png`、`icon-maskable-512.png`、`web/public/apple-touch-icon.png`

**Interfaces:**
- Produces: Task 2 的 manifest icons 引用 `/icons/icon-192.png`、`/icons/icon-512.png`、`/icons/icon-maskable-192.png`、`/icons/icon-maskable-512.png`;`index.html` 引用 `/favicon.svg`、`/apple-touch-icon.png`。

**图形定稿**(spec 授权 agent 手绘,此处即终稿;纯几何无字体):深底(近暗主题 `--bg`,取 `#1d1d26` 与纯黑启动背景区分)+ 琥珀金 `#f5b431` 四尖星(灵感火花)+ 两个渐弱小圆点(想法冒出来)。

- [ ] **Step 1: 确认产物目录不被 git 跟踪**

Run: `git check-ignore server/IdeaApp/wwwroot || echo NOT-IGNORED`
Expected: 有输出(路径被 ignore)。若 NOT-IGNORED,先停下向用户报告,不要继续。

- [ ] **Step 2: 写 `web/public/icons/icon.svg`**

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <!-- PWA any 图标:圆角底 + 灵感火花。maskable 版见 icon-maskable.svg(图形整体缩
       0.80 收进中心 safe zone;safe zone = 512 图上中心 80% 圆,半径 ~205px)。
       改这里后要重跑本目录的 magick 命令重生成 PNG(见 spec 2026-12-05-pwa-design)。 -->
  <rect width="512" height="512" rx="112" fill="#1d1d26"/>
  <path d="M256 116 C268 196 316 244 396 256 C316 268 268 316 256 396 C244 316 196 268 116 256 C196 244 244 196 256 116 Z" fill="#f5b431"/>
  <circle cx="392" cy="128" r="28" fill="#f5b431" opacity="0.55"/>
  <circle cx="128" cy="380" r="18" fill="#f5b431" opacity="0.3"/>
</svg>
```

- [ ] **Step 3: 写 `web/public/icons/icon-maskable.svg`**

与 icon.svg 的差别两处:底无 `rx`(maskable 必须全出血方形,系统自己裁圆);主图形整组 `<g transform="translate(256,256) scale(0.80) translate(-256,-256)">` 包裹(缩放后最远元素距中心 ~172px < 205px safe zone)。

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <!-- PWA maskable 图标:全出血方底(系统裁圆),图形整组缩 0.80 收进中心 safe zone
       (半径 ~205px)。any 版见 icon.svg。 -->
  <rect width="512" height="512" fill="#1d1d26"/>
  <g transform="translate(256,256) scale(0.80) translate(-256,-256)">
    <path d="M256 116 C268 196 316 244 396 256 C316 268 268 316 256 396 C244 316 196 268 116 256 C196 244 244 196 256 116 Z" fill="#f5b431"/>
    <circle cx="392" cy="128" r="28" fill="#f5b431" opacity="0.55"/>
    <circle cx="128" cy="380" r="18" fill="#f5b431" opacity="0.3"/>
  </g>
</svg>
```

- [ ] **Step 4: 栅格化**

```bash
cd web/public/icons
magick icon.svg -resize 192x192 PNG32:icon-192.png
magick icon.svg -resize 512x512 PNG32:icon-512.png
magick icon-maskable.svg -resize 192x192 PNG32:icon-maskable-192.png
magick icon-maskable.svg -resize 512x512 PNG32:icon-maskable-512.png
magick icon-maskable.svg -resize 180x180 PNG32:../apple-touch-icon.png
cp icon.svg ../favicon.svg
```

- [ ] **Step 5: 验证尺寸与格式**

Run: `cd web/public && magick identify icons/*.png apple-touch-icon.png | awk '{print $1, $3}'`
Expected: 5 行,依次 `icons/icon-192.png 192x192`、`icons/icon-512.png 512x512`、`icons/icon-maskable-192.png 192x192`、`icons/icon-maskable-512.png 512x512`、`apple-touch-icon.png 180x180`,格式均 PNG(PNG32 输出带 alpha 通道;apple-touch-icon 视觉不透明靠 SVG 里全覆盖的 rect)。

- [ ] **Step 6: Commit**

```bash
git add web/public/icons/ web/public/favicon.svg web/public/apple-touch-icon.png
git commit -m "feat(web): 手绘 PWA 图标——灵感火花几何 SVG,magick 栅格化 any/maskable 两套"
```

### Task 2: vite-plugin-pwa 接线(manifest + SW 生成)

**Files:**
- Modify: `web/package.json`、`web/package-lock.json`(npm i -D)
- Modify: `web/vite.config.ts`(挂插件)
- Modify: `web/tsconfig.json:8`(types 加 `"vite-plugin-pwa/client"`)
- Modify: `web/index.html`(favicon / apple-touch-icon 链接)

**Interfaces:**
- Consumes: Task 1 的 5 个 PNG + favicon.svg(public/ 下的文件 vite build 原样拷入 outDir)。
- Produces: build 产物 `wwwroot/sw.js`、`wwwroot/manifest.webmanifest`;虚拟模块 `virtual:pwa-register` 可被 import(Task 3 消费)。

- [ ] **Step 1: 安装依赖**

```bash
cd web && npm i -D vite-plugin-pwa
```

Run: `node -e "console.log(require('./node_modules/vite-plugin-pwa/package.json').version)"` — 确认 ≥2.0.0。

- [ ] **Step 2: `vite.config.ts` 挂插件**

`import { VitePWA } from 'vite-plugin-pwa';`,`plugins: [vue(), VitePWA({...})]`,选项固定如下:

```ts
VitePWA({
  // prompt:新 SW 装好后不自动接管,由 UpdatePrompt 弹提示、用户点了才刷新。
  // 因此这里绝不能配 workbox.skipWaiting / clientsClaim(见 spec 反目标)。
  registerType: 'prompt',
  manifest: {
    name: 'Idea 想法流',
    short_name: '想法流',
    lang: 'zh-CN',
    display: 'standalone',
    start_url: '/',
    theme_color: '#f6f6f8',
    background_color: '#f6f6f8',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    // 默认 glob 不递归子目录,icons/*.png 会漏 —— 显式递归全收。
    globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
    navigateFallback: 'index.html',
    // /api 是数据接口,绝不能被导航兜底拦成 HTML。
    navigateFallbackDenylist: [/^\/api\//],
  },
}),
```

- [ ] **Step 3: tsconfig 与 index.html**

- `web/tsconfig.json` 的 `"types"` 改为 `["vite/client", "vite-plugin-pwa/client"]`(virtual 模块的类型声明)。
- `web/index.html` 的 `<head>` 里、theme-color 两条 meta 之前加:

```html
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
```

- [ ] **Step 4: build 并断言产物**

```bash
cd web && npm run build
node -e '
const m = JSON.parse(require("fs").readFileSync("server/IdeaApp/wwwroot/manifest.webmanifest", "utf8"));
const fs = require("fs");
const assert = (c, msg) => { if (!c) { console.error("FAIL:", msg); process.exit(1); } };
assert(m.name === "Idea 想法流", "name");
assert(m.display === "standalone", "display");
assert(m.theme_color === "#f6f6f8", "theme_color");
assert(Array.isArray(m.icons) && m.icons.length === 4, "icons 数量");
for (const i of m.icons) assert(fs.existsSync("server/IdeaApp/wwwroot" + i.src), "icon 文件缺 " + i.src);
console.log("manifest OK");
'
ls server/IdeaApp/wwwroot/sw.js && rg -c "api" server/IdeaApp/wwwroot/sw.js
```

Expected: `manifest OK`、sw.js 存在且其源码里能搜到 denylist 的 api 正则(计数 ≥1)。

- [ ] **Step 5: 全量 vitest 不被插件破坏**

Run: `cd web && npm run test`
Expected: 全绿(插件在 vitest 下以 dev 形态加载,不应影响任何用例)。

- [ ] **Step 6: Commit**

```bash
git add web/package.json web/package-lock.json web/vite.config.ts web/tsconfig.json web/index.html
git commit -m "feat(web): 接入 vite-plugin-pwa——prompt 更新、/api 不缓存、图标进 manifest"
```

### Task 3: UpdatePrompt 组件(新版本提示,TDD)

**Files:**
- Test: `web/src/components/UpdatePrompt.spec.ts`(先写)
- Create: `web/src/components/UpdatePrompt.vue`
- Modify: `web/src/App.vue`(import + template 末尾挂 `<UpdatePrompt />`)

**Interfaces:**
- Consumes: `registerSW(options?) => (reloadPage?: boolean) => Promise<void>`(来自 `virtual:pwa-register`,Task 2 提供类型;`options.onNeedRefresh?: () => void` 在新 SW 就绪时被调)。
- Produces: 无导出;App.vue 挂载即生效。

**组件设计**:模块级单例 `reactive({ needRefresh: false })`(与 ToastHost.vue 同款「全局不用 Pinia、状态放模块作用域」约束);挂载时调 `registerSW({ immediate: true, onNeedRefresh })`;「刷新」按钮调 registerSW 的返回回调后 reload;「忽略」仅隐藏。**组件里不写** `'serviceWorker' in navigator` 守卫——插件实现自带守卫,单测靠 mock,加了守卫单测就摸不到回调。

- [ ] **Step 1: 写失败测试 `UpdatePrompt.spec.ts`**

```ts
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

// registerSW 与其返回的更新回调,组件挂载时会被调用一次。
const mocks = vi.hoisted(() => ({
  registerSW: vi.fn(),
  applyUpdate: vi.fn(),
}));

vi.mock('virtual:pwa-register', () => ({ registerSW: mocks.registerSW }));

import UpdatePrompt from './UpdatePrompt.vue';

/** 组件挂载时传给 registerSW 的 options(registerSW 只在挂载时调一次)。 */
function options(): { onNeedRefresh?: () => void } {
  return mocks.registerSW.mock.calls[0]?.[0] ?? {};
}

describe('UpdatePrompt', () => {
  beforeEach(() => {
    mocks.registerSW.mockReset().mockReturnValue(mocks.applyUpdate);
    mocks.applyUpdate.mockClear();
  });

  it('挂载时注册 SW(没注册就没有更新能力)', () => {
    const wrapper = mount(UpdatePrompt);
    expect(mocks.registerSW).toHaveBeenCalledTimes(1);
    expect(typeof options().onNeedRefresh).toBe('function');
    wrapper.unmount();
  });

  it('初始不显示提示', () => {
    const wrapper = mount(UpdatePrompt);
    expect(wrapper.find('.update-prompt').exists()).toBe(false);
    wrapper.unmount();
  });

  it('onNeedRefresh 后显示「发现新版本」与「刷新」「忽略」', async () => {
    const wrapper = mount(UpdatePrompt);
    options().onNeedRefresh?.();
    await flushPromises();
    expect(wrapper.get('.update-prompt').text()).toContain('发现新版本');
    expect(wrapper.get('.update-prompt__reload').text()).toBe('刷新');
    expect(wrapper.get('.update-prompt__dismiss').text()).toBe('忽略');
    wrapper.unmount();
  });

  it('点「刷新」走 SW 更新流程', async () => {
    const wrapper = mount(UpdatePrompt);
    options().onNeedRefresh?.();
    await flushPromises();
    await wrapper.get('.update-prompt__reload').trigger('click');
    expect(mocks.applyUpdate).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('点「忽略」隐藏提示且不触发更新', async () => {
    const wrapper = mount(UpdatePrompt);
    options().onNeedRefresh?.();
    await flushPromises();
    await wrapper.get('.update-prompt__dismiss').trigger('click');
    expect(wrapper.find('.update-prompt').exists()).toBe(false);
    expect(mocks.applyUpdate).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
```

- [ ] **Step 2: 跑红**

Run: `cd web && npx vitest run src/components/UpdatePrompt.spec.ts`
Expected: FAIL(模块 `./UpdatePrompt.vue` 不存在)。

- [ ] **Step 3: 实现 `UpdatePrompt.vue`**

结构与文案照上文设计;模板:`<div v-if="state.needRefresh" class="update-prompt" role="status">` 内含 `.update-prompt__text`(发现新版本)、`.update-prompt__reload`(刷新,`type="button"`)、`.update-prompt__dismiss`(忽略,`type="button"`、`aria-label="忽略本次更新提醒"`)。样式:fixed 右下角,`--panel` 底 `--border` 边 `--shadow` 影,刷新钮 `--accent` 底 `--accent-fg` 字;定位/z-index/圆角等惯例参考同目录 ToastHost.vue,窄屏(≤640px)时左右贴边留 12px。中文注释写清「为什么模块级单例」「为什么不能 skipWaiting(见 spec)」。

- [ ] **Step 4: 挂到 App.vue**

script 里 `import UpdatePrompt from './components/UpdatePrompt.vue';`,template 在 `<ToastHost />` 之后加 `<UpdatePrompt />`。

- [ ] **Step 5: 跑绿**

Run: `cd web && npx vitest run src/components/UpdatePrompt.spec.ts && npm run test`
Expected: 新用例 5 条全 PASS,全量 vitest 绿(App.vue 挂载不影响既有用例——它们不 mount App)。

- [ ] **Step 6: Commit**

```bash
git add web/src/components/UpdatePrompt.vue web/src/components/UpdatePrompt.spec.ts web/src/App.vue
git commit -m "feat(web): 新版本右下角 prompt 提示——onNeedRefresh 才弹,用户点了才切"
```

### Task 4: e2e 验证 + 全量回归

**Files:**
- Create: `web/e2e/pwa.spec.ts`
- Modify: `web/e2e/COVERAGE.md`(用例计数、新增 PWA 条目)

**Interfaces:**
- Consumes: Task 2 的 build 产物(e2e 的 `start-server.sh` 每轮 `npm run build` 后起 dotnet 服务,SW/manifest 随产物被同源托管);fixtures 约定 `import { test, expect } from './fixtures'`。

- [ ] **Step 1: 写 `web/e2e/pwa.spec.ts`(两条用例)**

Playwright 每个 test 全新 context,SW 必然重新注册,`waitForEvent('serviceworker')` 可靠;监听要在 `goto` **之前**挂上。

```ts
/**
 * PWA:service worker 注册、manifest 与图标可达、/api 不被导航兜底拦截。
 *
 * 产物由 start-server.sh 每轮 npm run build 出来,e2e 打的是真实生产产物。
 */
import { test, expect } from './fixtures';

test('PWA:SW 注册成功,manifest 与 4 个图标可达', async ({ page, request }) => {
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
```

- [ ] **Step 2: 跑新用例**

Run: `cd web && npm run e2e -- pwa.spec.ts`
Expected: 2 条 PASS(此步会触发一轮完整 build + 起服务,首次几分钟属正常)。

- [ ] **Step 3: 更新 `web/e2e/COVERAGE.md`**

Run `cd web && npx playwright test --list | tail -3` 取实际用例总数/文件数,更新头部「现有规模」一行;矩阵追加 PWA 分区(功能点:可安装 manifest、图标、SW 注册、`/api` 不缓存、新版本 prompt 提示——最后一项标 `—`,备注「单测覆盖,真实更新流程需发两个版本,不进 e2e」)。

- [ ] **Step 4: 全量回归**

Run: `cd web && npm run e2e`
Expected: 全部绿(既有 226 条 + 新 2 条;workers=1 单进程,耐心等)。

- [ ] **Step 5: Commit**

```bash
git add web/e2e/pwa.spec.ts web/e2e/COVERAGE.md
git commit -m "test(e2e): PWA 用例——SW 注册、manifest/图标可达、/api 不被兜底拦截"
```
