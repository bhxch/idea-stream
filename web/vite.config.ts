import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    vue(),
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
  ],
  base: '/',
  build: {
    // 产物直接落到后端的 wwwroot，由 ASP.NET Core 同源托管（Task 12 接线）。
    outDir: '../server/IdeaApp/wwwroot',
    emptyOutDir: true,
  },
  server: {
    // 开发时前端与后端不同源，用 Vite 自带的 proxy 把 /api 转发到后端。
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5080',
        changeOrigin: true,
      },
    },
  },
  test: {
    // 全局 jsdom：vue-router 在模块求值时就解构 window（用 history 模式），
    // 环境是 node 时只要有 spec import 了 router.ts 就会在收集阶段报
    // "window is not defined"。单文件 pragma 容易漏，这里全局设死。
    environment: 'jsdom',
    // vitest 5 + jsdom 31 下环境创建明显变慢（40 个文件累计 ~95s），
    // 高并发抢 CPU 时个别重用例（首页滚动加载那两个）偶发超过默认 5s。
    // 它们单跑稳定通过，超时是环境慢不是逻辑挂，全局放宽到 15s。
    testTimeout: 15000,
    // e2e/ 下的用例由 **Playwright** 跑（web/e2e/），不归 Vitest 管 ——
    // 它们 import 的是 @playwright/test，在 Vitest 里跑不起来。
    // Vitest 默认的 include 会把它们收进来，所以这里显式排掉。
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
