import vue from '@vitejs/plugin-vue';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [vue()],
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
