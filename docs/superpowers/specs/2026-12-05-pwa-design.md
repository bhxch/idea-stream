# PWA 支持(可安装为主)设计

日期:2026-12-05
状态:已批准

## 意图与动机

Idea 想法流前端目前是纯 Vue 3 SPA,不可安装、无离线壳。目标:让应用可安装到
手机/桌面(PWA),独立窗口打开,二次访问秒出界面(app shell 秒开)。数据照常
在线拉取——**不做**离线数据缓存与离线写入。

非目标:API 响应缓存、离线编辑队列与同步、推送通知(另一个量级的事)。
反目标:静默刷新打断使用中的页面(autoUpdate 之弊)。

本设计是未来「离线可用」(缓存 API 数据)的地基,两者不冲突。

## 现状约束(有利)

- vite 产物直接落 `server/IdeaApp/wwwroot`,`UseStaticFiles` +
  `MapFallbackToFile("index.html")` 同源托管 → SW 作用域天然为根 `/`,
  history 路由的 navigate fallback 已就绪。
- 用户经 `https://<端口>.gohome.bhxch.moe` 反代访问,HTTPS 满足 SW 注册条件。
- `index.html` 已有亮/暗双 `theme-color` meta,安装后标题栏配色能对上。
- e2e(`web/e2e/` + `start-server.sh`)起的是完整后端 + 前端产物,Playwright
  chromium 跑在 `127.0.0.1`(secure context)→ SW 可注册,验收链路现成。

## 方案取舍

| 方案 | 结论 |
|------|------|
| **vite-plugin-pwa generateSW**(选定) | 2.0.0 明确支持 Vite 8(peer 含 `^8.0.0`);自动生成 SW 与 manifest,维护成本最低 |
| 手写 SW / workbox-build | 无自定义缓存逻辑需求,纯增维护负担 |
| injectManifest 自定义 SW | 方案 1 不需要 |
| 完整离线(API 缓存 + 队列) | 用户明确排除,以后按需叠加 |

## 设计要点

1. **依赖与接线**:`web/` 加 `vite-plugin-pwa`(peer:`workbox-build`、
   `workbox-window`),`vite.config.ts` 挂插件;`registerType: 'prompt'`——
   出新版本时右下角轻提示「发现新版本,点击刷新」,用户点了才切,避免半刷新
   丢状态。
2. **manifest**:`name` "Idea 想法流"、`display: standalone`、
   `start_url: "/"`、`lang: zh-CN`、`theme_color: #f6f6f8`、
   `background_color: #f6f6f8`。manifest 的 theme_color 只能填一档,取亮色
   为默认——跟系统亮暗联动的完美方案在 manifest 里不存在,接受的权衡。
3. **图标**:agent 手绘极简几何 SVG(不依赖字体,纯形状,亮暗中性配色),
   栅格化为 PNG 192 / 512,并产出 maskable 变体(safe zone 留足)。
   落 `web/public/`,经 vite 进 precache 与 manifest。
4. **缓存边界**:precache 全部构建产物(HTML/JS/CSS);`/api` 明确排除——
   `navigateFallbackDenylist` 挡 `/api` 路径,不写任何 runtime caching 规则。
5. **开发环境**:dev 不启用 SW(插件默认行为),开发流零影响。
6. **验收**:
   - `npm run build` 产物含 `sw.js`、`manifest.webmanifest`、图标 PNG;
   - e2e 新增用例:SW 注册成功、manifest 与图标请求 200;
   - 既有 vitest + e2e 全绿。

## 留给实现者

- SVG 图标的具体图形(agent 设计,需在浅色底上清晰,maskable 版留 safe zone);
- SVG → PNG 栅格化工具选型(resvg / sharp 等,能跑通 192/512 两档即可);
- 「发现新版本」提示的具体 UI 形态(右下角轻提示,风格与现有主题四档兼容);
- e2e 用例的落点与命名,遵循 `web/e2e/` 现有约定。
