import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLongPress } from './useLongPress';

/**
 * 造一个指针事件。
 *
 * jsdom 没有 `PointerEvent` 构造器（只有真实浏览器有），所以用普通对象
 * 断言转型 —— composable 只读这四个成员（`pointerType` / 坐标 /
 * `preventDefault`），转型后行为与真事件一致。
 */
function pointer(pointerType: string, clientX: number, clientY: number): PointerEvent {
  // 单层 `as` 编不过（字面量对真事件缺一大半成员），TS 要求先转 unknown：
  // 这是「普通对象冒充事件」的标准写法，运行时行为一致。
  return { pointerType, clientX, clientY, preventDefault: vi.fn() } as unknown as PointerEvent;
}

/** 造一个 contextmenu 事件：断言「压不压系统菜单」只看 `preventDefault` 有没有被调。 */
function contextMenu(): MouseEvent {
  return { preventDefault: vi.fn() } as unknown as MouseEvent;
}

/** 造一个 click 事件：断言「拦不拦」看 `preventDefault` / `stopPropagation` 有没有被调。 */
function click(): MouseEvent {
  return { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as MouseEvent;
}

beforeEach(() => {
  // 长按的全部行为都由「450ms 到点」驱动，真实等待 450ms 会把测试拖慢，
  // 用假时钟手动拨：既快，又能精确断言「449ms 没触发、450ms 触发」。
  vi.useFakeTimers();
});

afterEach(() => {
  // 不还原的话假时钟会漏到别的 spec 文件，别人测试里真异步就全乱了。
  vi.useRealTimers();
});

describe('useLongPress', () => {
  it('touch 按下 450ms 后恰好触发一次（449ms 时还没有）', () => {
    const onLongPress = vi.fn();
    const handlers = useLongPress({ onLongPress });

    handlers.onPointerdown(pointer('touch', 10, 10));

    // 不到点不触发：默认延迟是 **450ms** 整，449ms 还不该有动静。
    vi.advanceTimersByTime(449);
    expect(onLongPress).not.toHaveBeenCalled();

    // 第 450ms 到点，恰好一次（不重复、不延迟到后面才补发）。
    vi.advanceTimersByTime(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it('按下后位移超过 8px（分多次 pointermove 累计）→ 不触发（滚动手势）', () => {
    const onLongPress = vi.fn();
    const handlers = useLongPress({ onLongPress });

    handlers.onPointerdown(pointer('touch', 100, 100));

    // 一次挪不够 8px、多次**累计**超过阈值：手机上滚动就是这样的小步连挪。
    // 每步都按「离起点的直线距离」算 —— 斜着绕也逃不掉。
    handlers.onPointermove(pointer('touch', 102, 100)); // 距起点 2px
    handlers.onPointermove(pointer('touch', 104, 100)); // 4px
    handlers.onPointermove(pointer('touch', 105, 105)); // √(5²+5²) ≈ 7.07px，还差一点
    handlers.onPointermove(pointer('touch', 108, 104)); // √(8²+4²) ≈ 8.94px > 8，判定为滚动

    // 到点也不该弹：滚动手势在按下时就取消了计时器。
    vi.advanceTimersByTime(1000);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('pointercancel / pointerup / pointerleave → 不触发', () => {
    const onLongPress = vi.fn();

    // 三条「手势提前结束」的路径各走一遍，任何一条都得把计时器掐掉：
    // cancel = 系统接管（来电、手势冲突）；up = 手指抬了；leave = 指针离了行。
    const cancelHandlers = useLongPress({ onLongPress });
    cancelHandlers.onPointerdown(pointer('touch', 0, 0));
    cancelHandlers.onPointercancel(pointer('touch', 0, 0));
    vi.advanceTimersByTime(450);
    expect(onLongPress).not.toHaveBeenCalled();

    const upHandlers = useLongPress({ onLongPress });
    upHandlers.onPointerdown(pointer('touch', 0, 0));
    upHandlers.onPointerup(pointer('touch', 0, 0));
    vi.advanceTimersByTime(450);
    expect(onLongPress).not.toHaveBeenCalled();

    const leaveHandlers = useLongPress({ onLongPress });
    leaveHandlers.onPointerdown(pointer('touch', 0, 0));
    leaveHandlers.onPointerleave(pointer('touch', 0, 0));
    vi.advanceTimersByTime(450);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('pointerType 为 mouse 时按住 1s 也不触发（触屏限定）', () => {
    const onLongPress = vi.fn();
    const handlers = useLongPress({ onLongPress });

    // 桌面鼠标「按住不动」是选中/拖拽的前奏，绝不能当长按。
    handlers.onPointerdown(pointer('mouse', 10, 10));
    vi.advanceTimersByTime(1000);

    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('触发后到抬起前不重复触发；contextmenu 在 touch 下压掉、mouse 下不压', () => {
    const onLongPress = vi.fn();
    const handlers = useLongPress({ onLongPress });

    // 触发之后手指还按着：小幅挪动（没超阈值）、时间再走，都不得再触发。
    handlers.onPointerdown(pointer('touch', 0, 0));
    vi.advanceTimersByTime(450);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    handlers.onPointermove(pointer('touch', 2, 0));
    vi.advanceTimersByTime(1000);
    expect(onLongPress).toHaveBeenCalledTimes(1);

    // touch 的 contextmenu：iOS/Android 长按默认弹系统菜单，必须压住。
    const touchMenu = contextMenu();
    handlers.onContextmenu(touchMenu);
    expect(touchMenu.preventDefault).toHaveBeenCalledTimes(1);

    // 抬手，手势结束。
    handlers.onPointerup(pointer('touch', 2, 0));

    // mouse 的 contextmenu：桌面右键是正常操作，不归这里管。
    handlers.onPointerdown(pointer('mouse', 0, 0));
    const mouseMenu = contextMenu();
    handlers.onContextmenu(mouseMenu);
    expect(mouseMenu.preventDefault).not.toHaveBeenCalled();
    handlers.onPointerup(pointer('mouse', 0, 0));
  });

  it('delayMs / moveThresholdPx 可覆盖（如 100ms）', () => {
    const onLongPress = vi.fn();
    const handlers = useLongPress({ onLongPress, delayMs: 100, moveThresholdPx: 20 });

    // 100ms 到点：99ms 还没有、100ms 触发 —— 覆盖真的生效了。
    handlers.onPointerdown(pointer('touch', 0, 0));
    vi.advanceTimersByTime(99);
    expect(onLongPress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    handlers.onPointerup(pointer('touch', 0, 0));

    // 阈值 20px：15px 的小挪不算滚动，照常触发；挪过 20px 才取消。
    handlers.onPointerdown(pointer('touch', 0, 0));
    handlers.onPointermove(pointer('touch', 15, 0));
    vi.advanceTimersByTime(100);
    expect(onLongPress).toHaveBeenCalledTimes(2);

    const cancelHandlers = useLongPress({ onLongPress, delayMs: 100, moveThresholdPx: 20 });
    cancelHandlers.onPointerdown(pointer('touch', 0, 0));
    cancelHandlers.onPointermove(pointer('touch', 21, 0));
    vi.advanceTimersByTime(100);
    expect(onLongPress).toHaveBeenCalledTimes(2);
  });

  it('长按触发后的那次 click 在捕获段被吞（防误开编辑/误翻勾选），且只吞一次', () => {
    const onLongPress = vi.fn();
    const handlers = useLongPress({ onLongPress });

    handlers.onPointerdown(pointer('touch', 0, 0));
    vi.advanceTimersByTime(450);
    // 抬手在前：补发的 click 是 pointerup **之后**才来的，标志必须活过抬起。
    handlers.onPointerup(pointer('touch', 0, 0));

    // 捕获段拦下这次 click：child（正文/勾选框）的 click 处理器比 article
    // 的冒泡处理器先跑，只有 preventDefault + stopPropagation 都到位，
    // 才既挡住原生勾选翻转、又不让事件落到 child 头上。
    const swallowed = click();
    handlers.onClickCapture(swallowed);
    expect(swallowed.preventDefault).toHaveBeenCalledTimes(1);
    expect(swallowed.stopPropagation).toHaveBeenCalledTimes(1);

    // 只吞触发后的那一次：新按压（没等到点就抬起）是普通点击，照常放行。
    handlers.onPointerdown(pointer('touch', 0, 0));
    handlers.onPointerup(pointer('touch', 0, 0));
    const normal = click();
    handlers.onClickCapture(normal);
    expect(normal.preventDefault).not.toHaveBeenCalled();
    expect(normal.stopPropagation).not.toHaveBeenCalled();
  });

  it('未触发长按的正常按压，click 不拦（普通点击路径零改动）', () => {
    const onLongPress = vi.fn();
    const handlers = useLongPress({ onLongPress });

    // 没等到点就抬手：普通点按，click 必须原样过去。
    handlers.onPointerdown(pointer('touch', 0, 0));
    handlers.onPointerup(pointer('touch', 0, 0));
    const normal = click();
    handlers.onClickCapture(normal);
    expect(normal.preventDefault).not.toHaveBeenCalled();
    expect(normal.stopPropagation).not.toHaveBeenCalled();
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('触屏长按触发后补发 click 丢失：下一次 mouse click 不被吞（mouse 按下也复位 fired）', () => {
    const onLongPress = vi.fn();
    const handlers = useLongPress({ onLongPress });

    // 触屏长按触发、抬手 —— 浏览器该补发的那次 click 丢了（比如被
    // pointercancel 接管、页面跳转），fired 标志滞留为真。
    handlers.onPointerdown(pointer('touch', 0, 0));
    vi.advanceTimersByTime(450);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    handlers.onPointerup(pointer('touch', 0, 0));

    // 混合触屏+鼠标的设备上，用户接着用鼠标正常点了一下：mouse 虽不参与
    // 长按，它的 pointerdown 也必须复位 fired —— 否则这次正常点击会被
    // onClickCapture 白吞一次（点了没反应，像是坏了）。
    handlers.onPointerdown(pointer('mouse', 0, 0));
    handlers.onPointerup(pointer('mouse', 0, 0));
    const normal = click();
    handlers.onClickCapture(normal);
    expect(normal.preventDefault).not.toHaveBeenCalled();
    expect(normal.stopPropagation).not.toHaveBeenCalled();
  });
});
