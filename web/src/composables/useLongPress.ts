/**
 * 长按的配置。
 */
export interface LongPressOptions {
  /** 长按成立时要做的事（Task 4 里是「打开动作单」）。 */
  onLongPress: () => void;
  /** 按住多少毫秒算长按。默认 450 —— 比系统长按(~500ms)略快，用户不觉得迟钝。 */
  delayMs?: number;
  /** 位移超过多少像素算「用户在滚动，取消长按」。默认 8 —— 手指自然抖动远小于它。 */
  moveThresholdPx?: number;
}

/**
 * 返回值直接 `v-bind` 到元素上：
 *
 * ```vue
 * <article v-bind="longPressHandlers" …>
 * ```
 *
 * 事件名全用 `on*` 形式就是为了让 `v-bind` 一把展开（Vue 模板会把它
 * 逐个绑成对应的 pointer/contextmenu 监听）。
 */
export type LongPressHandlers = {
  onPointerdown: (e: PointerEvent) => void;
  onPointermove: (e: PointerEvent) => void;
  onPointerup: (e: PointerEvent) => void;
  onPointercancel: (e: PointerEvent) => void;
  onPointerleave: (e: PointerEvent) => void;
  onContextmenu: (e: MouseEvent) => void;
  /**
   * click 的**捕获段**监听（`onClickCapture` 的 `Capture` 后缀会被 Vue
   * 绑成 `addEventListener(…, { capture: true })`）。
   *
   * 长按触发后抬手，浏览器还会补发一个 click；它落在条目内部的
   * 正文（误开编辑框）或勾选框（误翻转）上。child 自己的 click 处理器
   * 比 article 的**冒泡**处理器先跑，等冒泡到 article 再拦已经晚了 ——
   * 所以必须站到捕获段，在事件进 child 之前把它吞掉。
   */
  onClickCapture: (e: MouseEvent) => void;
};

/**
 * 长按手势：按住 delayMs 毫秒不动就触发，滚动 / 抬手 / 系统接管都取消。
 *
 * 为什么自己造而不是用 CSS / 原生事件：
 * - 移动端「长按呼出动作单」没有现成事件，系统长按（`contextmenu`）弹的
 *   是系统菜单而且各端时机不一，只有自己掐表才拿得回控制权；
 * - 手机上列表是可以滚的 —— 长按计时期间手指带着页面滚起来是常态，
 *   误弹一张全屏动作单比「少弹一次」糟糕得多，所以位移一超阈值立刻取消。
 *
 * 为什么限定 touch/pen：桌面鼠标「按住不动」是文本选中/拖拽的前奏，
 * 把它当长按会让桌面用户按住条目时莫名其妙弹菜单。
 *
 * 触发后抬手，浏览器还会补发一个 click —— 不拦的话它落在正文上误开
 * 编辑框、落在勾选框上误翻转。{@link onClickCapture} 在捕获段把它吞掉，
 * 普通点击完全不受影响。
 *
 * 状态是**每次调用一份**（闭包变量）：一个页面里每条想法一个长按目标，
 * 各自的计时器、起点、触发标志必须互不干扰 —— 这里不是 useTagMode 那种
 * 全页共享的偏好，做成模块级单例就错了。
 *
 * 用法（Task 4 的 MessageItem）：
 *
 * ```ts
 * const longPressHandlers = useLongPress({ onLongPress: () => { sheetOpen.value = true; } });
 * ```
 */
export function useLongPress(options: LongPressOptions): LongPressHandlers {
  /** 按住多少毫秒触发。 */
  const delayMs = options.delayMs ?? 450;
  /** 位移超过多少像素判定为滚动并取消。 */
  const moveThresholdPx = options.moveThresholdPx ?? 8;

  /** 在等的计时器 id；`undefined` = 没有手势在进行（未按下 / 已取消 / 已触发）。 */
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** 按下的起点坐标：位移从这里量起（不是从上一个 move 量，见 onPointermove）。 */
  let startX = 0;
  let startY = 0;

  /**
   * 长按已经触发，它补发的 click 还没处理掉。
   *
   * 两个用途：触发之后手指多半还按着，pointermove 会继续来 —— 有这个
   * 标志才能把「触发后的后续事件」整体无视，保证一次按压只触发一次；
   * 抬手后浏览器补发的 click（见 {@link onClickCapture}）要靠它认出来
   * 并吞掉。复位点只有两处：吞掉那次 click、下一次 pointerdown 的入口
   * （防补发 click 没来 —— 比如被 pointercancel 接管 —— 时标志滞留；
   * 复位在 mouse 早退**之前**，见 onPointerdown 里的注释）。
   * **pointerup 不复位**：click 在抬起之后才来，抬起就清标志就拦不住了。
   */
  let fired = false;

  /**
   * 最近一次按下用的指针类型。
   *
   * `contextmenu` 是 `MouseEvent`，事件本身没有 `pointerType` 可看；而它
   * 只该在触屏长按的场景下被压掉（桌面右键是正常操作）。所以记住最近
   * 一次 pointerdown 的类型：长按的 contextmenu 一定发生在某次按下之后，
   * 这个「最近值」在 touch（长按中）与 mouse（右键）两种场景下都是对的。
   * 抬手不清空 —— 桌面右键的 contextmenu 是在 pointerup **之后**来的。
   */
  let lastPointerType = '';

  /** 掐掉在等的计时器（没有在等的就什么都不做）。 */
  function cancelTimer(): void {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  /** 手势提前结束（抬起 / 取消 / 离开）的三条路径共用这一条清理。 */
  function release(): void {
    cancelTimer();
    // 不在这里复位 fired：长按触发后补发的 click 在 pointerup **之后**
    // 才来，标志得活到 onClickCapture 吞掉它为止（复位点见 fired 注释）。
  }

  function onPointerdown(e: PointerEvent): void {
    // contextmenu 的判定要用（见 lastPointerType 的注释）。
    lastPointerType = e.pointerType;
    // 新按压从干净状态开始 —— 统一在入口处复位。mouse 虽不参与长按，
    // 也得走到这条复位：混合触屏+鼠标的设备上，长按触发后补发的 click
    // 若丢了（被 pointercancel 接管、页面跳转），滞留的标志会把下一次
    // 鼠标点击也白吞一次；复位若放在 touch 分支里就救不了这条路径。
    fired = false;
    // 鼠标不参与长按：不记起点、不起计时器，直接当没按。
    if (e.pointerType === 'mouse') {
      return;
    }
    // 极端情况下上一按的计时器还挂着（漏发了 up/cancel）：
    // 先掐掉再重新起，不然旧计时器会在错误的时间点开火。
    cancelTimer();
    startX = e.clientX;
    startY = e.clientY;
    timer = setTimeout(() => {
      // 到点了：先把状态收干净（timer 归位、置已触发），再通知调用方。
      timer = undefined;
      fired = true;
      options.onLongPress();
      // 尽力触觉反馈：告诉用户「长按成立、动作单来了」。
      // vibrate 各端支持不一（iOS Safari 没有），jsdom 里也没有 ——
      // 任何失败都得吞掉，它只是锦上添花，不能让手势本身报错。
      try {
        navigator.vibrate?.(10);
      } catch {
        // 忽略：没有震动能力就算了。
      }
    }, delayMs);
  }

  function onPointermove(e: PointerEvent): void {
    // 触发过就到抬起为止一律无视后续 move（「一次按压只触发一次」
    // 就是这条线在守）。
    if (fired) {
      return;
    }
    // 没有在等的计时器（未按下 / 已被滚动取消）就没什么可取消的。
    // 它与上一条互为表里（fired 为真时计时器必然已归位），但各自
    // 表达一条不变量 —— 改状态机的人得两处都过目，所以并排保留。
    if (timer === undefined) {
      return;
    }
    // 位移按「离起点的直线距离」算，而不是跟上一个 move 的增量：
    // 用户沿着斜线慢慢滚，每小步的增量都不超阈值，但离起点早就超了 ——
    // 按起点量，多次 move 自然累计，绕路也逃不掉。
    const distance = Math.hypot(e.clientX - startX, e.clientY - startY);
    if (distance > moveThresholdPx) {
      // 这是滚动手势：掐掉计时器，长按作废。不置 fired —— 手势本身
      // 还没结束，up/cancel 还会来，让它们走 release 的正常清理。
      cancelTimer();
    }
  }

  function onContextmenu(e: MouseEvent): void {
    // 只压 touch/pen 的系统菜单（iOS/Android 长按默认弹的那个）；
    // mouse 的右键菜单是桌面正常操作，放行。
    if (lastPointerType !== 'touch' && lastPointerType !== 'pen') {
      return;
    }
    e.preventDefault();
  }

  function onClickCapture(e: MouseEvent): void {
    // 普通点击（没触发过长按）一丝一毫都不能动：这里什么都不做，
    // 连 preventDefault 都不碰，点按正文开编辑、点勾选框翻转照旧。
    if (!fired) {
      return;
    }
    // 长按触发后补发的 click：preventDefault 挡住原生行为（勾选框翻转
    // 等），stopPropagation 挡住 child 的 click 处理器（正文误开编辑框）
    // —— 捕获段先于 child 执行，这两个一起上才能吞干净。
    e.preventDefault();
    e.stopPropagation();
    // 只吞这一次：吞完就复位，用户接着的正常点击不受影响。
    fired = false;
  }

  return {
    onPointerdown,
    onPointermove,
    // 三个「手势结束」事件走同一条清理路径：无参函数满足监听的签名，
    // 也免得三份一模一样、只用到不了参数的包装函数。
    onPointerup: release,
    onPointercancel: release,
    onPointerleave: release,
    onContextmenu,
    onClickCapture,
  };
}
