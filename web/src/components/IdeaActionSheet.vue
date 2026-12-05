<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import type { Idea } from '../api/types';
import { showToast } from './ToastHost.vue';

const props = defineProps<{
  /** 是否展开。 */
  open: boolean;
  /** 目标条目；与 open 一起守门，null 时什么都不渲染。 */
  idea: Idea | null;
}>();

const emit = defineEmits<{
  /** 关闭（遮罩点击 / Esc / 任一动作执行后都关）。 */
  close: [];
  /** 切换完成状态（带条目 id）。 */
  'toggle-done': [id: string];
  /** 开始编辑标签（带条目 id）。 */
  'edit-tags': [id: string];
  /** 直接软删（带条目 id，无二次确认 —— 设计稿拍定点 3，回收站可捞回）。 */
  remove: [id: string];
}>();

/**
 * 面板根节点：打开时聚焦它，Esc 才有关落点（键盘路径见设计稿），
 * 也让读屏器第一时间落在对话框上。
 */
const panel = ref<HTMLElement | null>(null);

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    await nextTick(); // 等 v-if 把面板挂出来，ref 才有值
    panel.value?.focus();
  },
  { immediate: true },
);

/** 点了任一动作后面板都要收走：动作单是「点完即走」的一次性菜单。 */
function close(): void {
  emit('close');
}

function onToggleDone(): void {
  if (!props.idea) return;
  emit('toggle-done', props.idea.id);
  close();
}

function onEditTags(): void {
  if (!props.idea) return;
  emit('edit-tags', props.idea.id);
  close();
}

function onRemove(): void {
  if (!props.idea) return;
  emit('remove', props.idea.id);
  close();
}

/** 复制正文。剪贴板在部分浏览器/非安全上下文不可用，失败兜成一条 error 提示，不抛出去。 */
async function onCopy(): Promise<void> {
  if (!props.idea) return;
  const content = props.idea.content;
  try {
    await navigator.clipboard.writeText(content);
    showToast('已复制');
  } catch {
    showToast('复制失败', 'error');
  }
  close();
}
</script>

<template>
  <Teleport to="body">
    <Transition name="idea-sheet">
      <!-- @click.self：点动作项的事件会冒泡到遮罩，只认点在遮罩本体上的那次。 -->
      <div v-if="open && idea" class="idea-sheet__overlay" @click.self="emit('close')">
        <div
          ref="panel"
          class="idea-sheet__panel"
          role="dialog"
          aria-modal="true"
          aria-label="条目操作"
          tabindex="-1"
          @keydown.esc="emit('close')"
        >
          <button class="idea-sheet__action" type="button" @click="onToggleDone">
            {{ idea.done ? '取消完成' : '标记完成' }}
          </button>
          <button class="idea-sheet__action" type="button" @click="onCopy">复制正文</button>
          <button class="idea-sheet__action" type="button" @click="onEditTags">🏷 编辑标签</button>
          <button class="idea-sheet__action idea-sheet__action--danger" type="button" @click="onRemove">
            🗑 删除
          </button>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* 遮罩：盖住整屏，面板沉在底部。z-index 高于普通页面与 MergeDialog(40)，低于 Toast(100)。 */
.idea-sheet__overlay {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: flex-end;
  background: rgba(0, 0, 0, 0.35);
}

.idea-sheet__panel {
  display: flex;
  flex-direction: column;
  width: 100%;
  /* iOS 底部小黑条别压住最后一个动作项。 */
  padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid var(--border);
  border-radius: 12px 12px 0 0;
  background: var(--panel);
  box-shadow: var(--shadow);
  /* 聚焦只是给 Esc 找落点，不画焦点圈。 */
  outline: none;
}

.idea-sheet__action {
  min-height: 44px; /* 移动端点按目标下限 */
  border: none;
  border-bottom: 1px solid var(--border);
  background: none;
  color: var(--fg);
  cursor: pointer;
}

.idea-sheet__action:last-child {
  border-bottom: none;
}

.idea-sheet__action:active {
  background: var(--chip-bg);
}

.idea-sheet__action--danger {
  color: var(--danger);
}

/*
 * 出入场：遮罩淡入淡出，面板自下滑入/滑出。
 * 动效偏好者由全局 prefers-reduced-motion(base.css)压成 0.01ms 兜底。
 */
.idea-sheet-enter-active,
.idea-sheet-leave-active {
  transition: opacity 150ms ease;
}

/* 出场动画那 200ms 里 open 已是 false,别让遮罩接住新的点击(重复 emit close)。 */
.idea-sheet-leave-active {
  pointer-events: none;
}

.idea-sheet-enter-active .idea-sheet__panel,
.idea-sheet-leave-active .idea-sheet__panel {
  transition: transform 200ms ease;
}

.idea-sheet-enter-from,
.idea-sheet-leave-to {
  opacity: 0;
}

.idea-sheet-enter-from .idea-sheet__panel,
.idea-sheet-leave-to .idea-sheet__panel {
  transform: translateY(100%);
}
</style>
