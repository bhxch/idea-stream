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
    // 提示先收、刷新随后发生 —— 别让「点了刷新」之后提示还挂在屏上。
    expect(wrapper.find('.update-prompt').exists()).toBe(false);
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
