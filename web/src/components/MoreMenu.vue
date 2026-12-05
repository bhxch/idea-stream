<script setup lang="ts">
import { ref } from 'vue';
import { useDropdown } from '../composables/useDropdown';
import { useTheme, type ThemeSetting } from '../composables/useTheme';

const emit = defineEmits<{
  /** 去项目管理页。 */
  manageProjects: [];
  /** 去回收站页。 */
  trash: [];
  /** 去 Webhook 页。 */
  webhooks: [];
}>();

/** 组件根节点：用来判断「点的是不是组件内部」。 */
const root = ref<HTMLElement | null>(null);

/**
 * 下拉面板（展开状态 + 点外面收起 / Esc 收起）。
 *
 * 这段逻辑原先在三个组件里各抄了一份，收敛到 {@link useDropdown} 里。
 */
const { open } = useDropdown(root);

/**
 * 主题四档(共用 useTheme 的模块级单例:这里改,页面上其它用主题的地方立刻同步)。
 *
 * 先例同 HomePage 直接用 useTagMode:一个菜单项的小偏好不值得再包一层。
 */
const { theme, setTheme } = useTheme();

/** 主题四档的菜单文案(顺序即展示顺序;value 直接当 setTheme 的入参)。 */
const THEME_OPTIONS: Array<{ value: ThemeSetting; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'amoled', label: 'AMOLED' },
];

/** 去项目管理页（顺手收起面板）。 */
function goManageProjects(): void {
  emit('manageProjects');
  open.value = false;
}

/** 去回收站页（顺手收起面板）。 */
function goTrash(): void {
  emit('trash');
  open.value = false;
}

/** 去 Webhook 页（顺手收起面板）。 */
function goWebhooks(): void {
  emit('webhooks');
  open.value = false;
}
</script>

<template>
  <div ref="root" class="more-menu">
    <button
      class="more-menu__trigger"
      type="button"
      aria-label="更多"
      aria-haspopup="true"
      :aria-expanded="open"
      @click="open = !open"
    >
      ⋯
    </button>

    <div v-if="open" class="more-menu__panel dropdown-panel">
      <!--
        主页原来没有管理页导航条（PageNav 只挂在四个管理页上），
        手机上进回收站要点两步：⋯ → 项目管理 → 回收站。
        这里把三个入口直接摆在手边。
      -->
      <button class="more-menu__item" type="button" @click="goManageProjects">项目管理</button>
      <button class="more-menu__item" type="button" @click="goTrash">回收站</button>
      <button class="more-menu__item" type="button" @click="goWebhooks">Webhook</button>

      <!--
        主题区:点一项立即生效并**保持面板展开** —— 连续预览四档效果是真实需求
        (点外部 / Esc 才收起,与 useDropdown 现行为一致,这里不加收起逻辑)。
        当前档前缀 ✓(纯文本,不引图标库),与 useTheme 的当前选择互斥。
      -->
      <div class="more-menu__divider" aria-hidden="true"></div>
      <div class="more-menu__heading">主题</div>
      <button
        v-for="option in THEME_OPTIONS"
        :key="option.value"
        class="more-menu__item"
        type="button"
        @click="setTheme(option.value)"
      >
        {{ theme === option.value ? '✓ ' : '' }}{{ option.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.more-menu {
  position: relative;
}

/*
 * 面板：外观照共享的 .dropdown-panel（styles/dropdown.css），
 * 这里只留自己的差异：宽度与右上角对齐（菜单在顶栏的最右端）。
 *
 * （「点外面收起 / Esc 收起」那段 JS 逻辑已收敛到
 *  web/src/composables/useDropdown.ts —— 别再在这里抄一份。）
 */
.more-menu__panel {
  right: 0;
  left: auto;
  min-width: 140px;
}

.more-menu__item {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 4px 8px;
  border: none;
  border-radius: 6px;
  text-align: left;
  white-space: nowrap;
}

.more-menu__item:hover {
  background: var(--chip-bg);
}

/* 主题区与导航区之间的一道分隔线(纯视觉,对辅助技术藏起来)。 */
.more-menu__divider {
  margin: 4px 0;
  border-top: 1px solid var(--border);
}

/* 「主题」小标题:不可点,只是把下面四项归成一组。 */
.more-menu__heading {
  padding: 4px 8px;
  font-size: 12px;
  color: var(--muted);
}

/*
 * 手机上点按目标不小于 32×32。
 *
 * 触发器只有一个符号、菜单项只有一行字高，手指都点不中 ——
 * 窄屏上把它们撑到 32px 高。
 */
@media (max-width: 767px) {
  .more-menu__trigger,
  .more-menu__item {
    min-width: 32px;
    min-height: 32px;
  }
}
</style>
