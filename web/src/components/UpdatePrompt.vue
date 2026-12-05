<script lang="ts">
import { reactive } from 'vue';
import { registerSW } from 'virtual:pwa-register';

/**
 * 「有新版本」是全局事实,组件只挂一份(App.vue 末尾),所以状态放模块级
 * 单例 —— 与 ToastHost 同款约束(全局不用 Pinia)。放组件实例里的话,
 * 组件重挂会把这个事实丢掉。
 *
 * 为什么是 prompt 而不是自动刷新:SW 更新一落地就 reload 的话,用着一半
 * 的页面(输入框里的草稿、展开的面板)会被硬切成新版 —— 见 PWA spec
 * (docs/superpowers/specs/2026-12-05-pwa-design.md)的反目标。这里只在
 * onNeedRefresh(新 SW 装好、等接管)时弹提示,用户点了才切。
 *
 * 多标签行为(有意为之,别当 bug 报):同源多个标签页都收到过 waiting 事件、
 * 都挂了更新监听 —— A 标签点「刷新」让 SW 接管后,B 标签会被**插件**自动
 * reload(用户在 B 里没点也会动)。这是 skipWaiting 流的标准安全形态:
 * 不跟着 reload 的话 B 会混用新旧两套 precache,状态不一致才是真问题。
 */
const state = reactive({ needRefresh: false });

/** registerSW 返回的更新回调:用户点「刷新」才调,让等待中的 SW 接管并 reload。 */
let applyUpdate: (() => Promise<void>) | null = null;

export default {
  name: 'UpdatePrompt',
  setup() {
    // 插件实现自带 'serviceWorker' in navigator 守卫,这里不再包一层 ——
    // 包了的话单测(jsdom 无 serviceWorker)就摸不到 onNeedRefresh 回调了。
    applyUpdate = registerSW({
      immediate: true,
      onNeedRefresh() {
        state.needRefresh = true;
      },
    });

    /** 点「刷新」:让新 SW 接管 + reload。提示先收,刷新随后发生。 */
    function refresh(): void {
      applyUpdate?.();
      state.needRefresh = false;
    }

    /** 点「忽略」:只收提示。SW 仍处等待态,下次访问会再次提醒。 */
    function dismiss(): void {
      state.needRefresh = false;
    }

    return { state, refresh, dismiss };
  },
};
</script>

<template>
  <div v-if="state.needRefresh" class="update-prompt" role="status">
    <span class="update-prompt__text">发现新版本</span>
    <button class="update-prompt__reload" type="button" @click="refresh">刷新</button>
    <button
      class="update-prompt__dismiss"
      type="button"
      aria-label="忽略本次更新提醒"
      @click="dismiss"
    >
      忽略
    </button>
  </div>
</template>

<style scoped>
.update-prompt {
  position: fixed;
  right: 16px;
  bottom: 16px;
  /* ToastHost 也占右下(z-index 100):更新提示更重要,盖在它上面。 */
  z-index: 101;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--panel);
  box-shadow: var(--shadow);
}

.update-prompt__text {
  color: var(--fg);
}

.update-prompt__reload {
  padding: 4px 12px;
  border: none;
  border-radius: 6px;
  background: var(--accent);
  color: var(--accent-fg);
  cursor: pointer;
}

.update-prompt__dismiss {
  padding: 4px 8px;
  border: none;
  border-radius: 6px;
  background: none;
  color: var(--muted);
  cursor: pointer;
}

@media (max-width: 640px) {
  .update-prompt {
    right: 12px;
    bottom: 12px;
    left: 12px;
    justify-content: space-between;
  }
}
</style>
