import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import type { Idea } from '../api/types';
import IdeaActionSheet from './IdeaActionSheet.vue';

/**
 * showToast 整模块替换成假实现：真 ToastHost 的提示队列是模块级单例，
 * 跨用例会串味（前一个用例弹的「已复制」可能还没过期），假实现断言最直接。
 */
const { showToastMock } = vi.hoisted(() => ({ showToastMock: vi.fn() }));
vi.mock('./ToastHost.vue', () => ({ showToast: showToastMock }));

/** 一条想法。 */
function makeIdea(id: string, content: string, done = false): Idea {
  return {
    id,
    projectId: 'project-1',
    content,
    tags: [],
    done,
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:00:00Z',
  };
}

/** 默认挂载：打开 + 一条未完成的条目。显式传 idea: null 时组件确实拿到 null（默认值只补 undefined）。 */
function mountSheet(overrides: { open?: boolean; idea?: Idea | null } = {}) {
  const { open = true, idea = makeIdea('idea-1', '一段想法') } = overrides;
  return mount(IdeaActionSheet, { props: { open, idea } });
}

/**
 * 组件 Teleport 到 body，wrapper.find 够不到传送出去的 DOM，
 * 按文案在 document 里找动作项（模板里文案独占一行，textContent 就是原文）。
 */
function findAction(text: string): DOMWrapper<HTMLButtonElement> {
  const el = [...document.querySelectorAll<HTMLButtonElement>('.idea-sheet__action')].find(
    (button) => button.textContent?.trim() === text,
  );
  if (!el) throw new Error(`动作项不存在：${text}`);
  return new DOMWrapper(el);
}

/** jsdom 没有 clipboard API：按需挂一个假 writeText（afterEach 里摘掉）。 */
function stubClipboard(writeText: Mock<(text: string) => Promise<void>>): void {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

enableAutoUnmount(afterEach);

afterEach(() => {
  showToastMock.mockClear();
  delete (navigator as unknown as { clipboard?: unknown }).clipboard;
});

describe('IdeaActionSheet', () => {
  it('open=false 或 idea=null 时不渲染任何内容', () => {
    mountSheet({ open: false });
    expect(document.querySelector('.idea-sheet__overlay')).toBeNull();

    mountSheet({ idea: null });
    expect(document.querySelector('.idea-sheet__overlay')).toBeNull();
  });

  it('打开时四个动作项文案正确（done 决定首项是标记还是取消完成）', async () => {
    const wrapper = mountSheet({ idea: makeIdea('idea-1', 'x', false) });
    const texts = [...document.querySelectorAll('.idea-sheet__action')].map(
      (button) => button.textContent?.trim(),
    );
    expect(texts).toEqual(['标记完成', '复制正文', '🏷 编辑标签', '🗑 删除']);

    await wrapper.setProps({ idea: makeIdea('idea-1', 'x', true) });
    expect(document.querySelector('.idea-sheet__action')?.textContent?.trim()).toBe('取消完成');
  });

  it('点「标记完成」→ emit toggle-done 带该 id，并 emit close 关掉面板', async () => {
    const wrapper = mountSheet({ idea: makeIdea('idea-1', 'x') });

    await findAction('标记完成').trigger('click');

    expect(wrapper.emitted('toggle-done')).toEqual([['idea-1']]);
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('点「🗑 删除」→ emit remove 带该 id（直接软删，无二次确认）', async () => {
    const wrapper = mountSheet({ idea: makeIdea('idea-1', 'x') });

    await findAction('🗑 删除').trigger('click');

    expect(wrapper.emitted('remove')).toEqual([['idea-1']]);
  });

  it('点遮罩 / 按 Esc → emit close', async () => {
    const wrapper = mountSheet();

    const overlay = document.querySelector('.idea-sheet__overlay');
    expect(overlay).not.toBeNull();
    await new DOMWrapper(overlay!).trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);

    // Esc 落点是被聚焦的面板本身（打开时组件会 nextTick 聚焦它）。
    const panel = document.querySelector('.idea-sheet__panel');
    await new DOMWrapper(panel!).trigger('keydown', { key: 'Escape' });
    expect(wrapper.emitted('close')).toHaveLength(2);
  });

  it('复制成功 → 正文写入剪贴板，弹「已复制」，面板关闭', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    stubClipboard(writeText);
    const wrapper = mountSheet({ idea: makeIdea('idea-1', '要复制的正文') });

    await findAction('复制正文').trigger('click');
    await flushPromises();

    expect(writeText).toHaveBeenCalledWith('要复制的正文');
    expect(showToastMock).toHaveBeenCalledWith('已复制');
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('复制失败 → 弹「复制失败」错误提示，面板关闭，不抛未捕获异常', async () => {
    stubClipboard(vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error('write denied')));
    const wrapper = mountSheet({ idea: makeIdea('idea-1', '内容') });

    await findAction('复制正文').trigger('click');
    await flushPromises();

    expect(showToastMock).toHaveBeenCalledWith('复制失败', 'error');
    expect(wrapper.emitted('close')).toHaveLength(1);
    // 若组件没把 reject 吃进 try/catch，上面的 flushPromises 会让未捕获的
    // rejection 冒给 vitest、把本用例判失败 —— 断言能走到就说明异常被兜住了。
  });
});
