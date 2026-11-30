/**
 * 弹层定位：把面板固定到视口坐标，绕开 overflow 祖先的裁剪。
 *
 * 绝对定位的面板会被最近的 overflow: hidden/auto 祖先裁掉（表格单元格、
 * 卡片、滚动容器里很常见）。这里改成 position: fixed 并按触发元素的
 * 视口坐标摆放，同时做上下翻转、左右对齐与视口边距收敛，避免贴边时被截断。
 *
 * 面板在关闭态由各自组件用 `display: none` 隐藏；调用本函数前面板必须已经
 * 可见（否则量不到尺寸）。
 */

/** 面板展开方向 */
export type PopupSide = 'bottom' | 'top';

/** 面板与触发元素的对齐边 */
export type PopupAlign = 'start' | 'end';

export interface PopupPlacement {
  /** 面板与触发元素的间距（px），默认 4 */
  offset?: number;
  /** 首选展开方向，默认 bottom；空间不足时会翻转到另一侧 */
  prefer?: PopupSide;
  /**
   * 与触发元素对齐的一边，默认 start。
   * `start` 对齐左边缘（LTR），`end` 对齐右边缘。
   */
  align?: PopupAlign;
  /**
   * 是否与触发元素等宽，默认 true（保持既有行为）。
   * 置为 false 时不写内联宽度，由面板自身的 CSS 决定宽度（例如
   * `width: max-content`），这里只负责把它夹进视口。
   */
  matchWidth?: boolean;
  /**
   * 是否把面板高度压到当前方向可用的空间，默认 false。
   * 开启后会在内联样式上写 `max-height`，面板需要自己能滚动。
   */
  constrainHeight?: boolean;
  /** 面板与视口边缘的最小距离（px），默认 8 */
  viewportPadding?: number;
}

export interface PopupAnchor {
  /** 触发元素；与 `anchorRect` 二选一 */
  trigger?: HTMLElement | null;
  /**
   * 直接用一块矩形作为锚点（例如光标的插入点、或某个不便于当触发元素的框）。
   * 存在时优先于 `trigger`。
   */
  anchorRect?: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right' | 'width' | 'height'>;
  /** 面板元素 */
  panel: HTMLElement;
}

const DEFAULT_PADDING = 8;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/** 取值并兜底，避免 NaN 把面板定到视口外 */
function px(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * 依据锚点位置摆放面板。
 *
 * 面板会被就地改写成 `position: fixed` 并给出视口坐标；关闭时用
 * {@link resetPopup} 清掉内联样式。
 *
 * @example
 * ```ts
 * positionPopup({ trigger: this.trigger, panel }, { prefer: 'bottom' });
 * // 不跟触发元素等宽、限制高度、右对齐
 * positionPopup({ anchorRect: caretRect, panel }, {
 *   matchWidth: false,
 *   align: 'end',
 *   constrainHeight: true,
 * });
 * ```
 */
export function positionPopup(anchor: PopupAnchor, options: PopupPlacement = {}): void {
  const { trigger, panel, anchorRect } = anchor;
  const offset = options.offset ?? 4;
  const prefer: PopupSide = options.prefer ?? 'bottom';
  const align: PopupAlign = options.align ?? 'start';
  const matchWidth = options.matchWidth ?? true;
  const constrainHeight = options.constrainHeight ?? false;
  const padding = options.viewportPadding ?? DEFAULT_PADDING;

  const sourceRect = anchorRect ?? trigger?.getBoundingClientRect();
  if (!sourceRect) {
    throw new TypeError('positionPopup: 需要传入 trigger 或 anchorRect');
  }

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  // 触发元素可能有一部分在视口外（容器需要滚动才看得到）：按可视范围收敛，
  // 否则翻转会算出视口外的坐标。
  const anchorTop = clamp(px(sourceRect.top), 0, viewportHeight);
  const anchorBottom = clamp(px(sourceRect.bottom), 0, viewportHeight);
  const anchorLeft = px(sourceRect.left);
  const anchorRight = px(sourceRect.right);
  const anchorWidth = px(sourceRect.width, anchorRight - anchorLeft);

  // 1) 先摆到视口外再测量：fixed 元素不影响文档流，但会参与绘制，
  //    直接在原点测量可能闪一帧。同一帧内完成测量与定位，用户看不到。
  panel.style.position = 'fixed';
  panel.style.top = '-9999px';
  panel.style.left = '-9999px';
  panel.style.maxHeight = '';
  if (matchWidth) {
    const width = Math.round(anchorWidth);
    panel.style.width = `${width}px`;
    panel.style.minWidth = `${width}px`;
    panel.style.maxWidth = `${Math.round(Math.max(0, viewportWidth - padding * 2))}px`;
  } else {
    // 宽度交给面板自己的 CSS（例如 max-content）；这里只做视口收敛
    panel.style.width = '';
    panel.style.minWidth = '';
    panel.style.maxWidth = `${Math.round(Math.max(0, viewportWidth - padding * 2))}px`;
  }

  const measuredWidth = panel.offsetWidth;
  const measuredHeight = panel.offsetHeight;

  // 2) 纵向：优先首选方向，放不下且另一侧更宽裕时翻转
  const spaceBelow = viewportHeight - anchorBottom - offset - padding;
  const spaceAbove = anchorTop - offset - padding;
  const spaceOf = (side: PopupSide) => (side === 'bottom' ? spaceBelow : spaceAbove);

  let side = prefer;
  if (measuredHeight > spaceOf(side)) {
    const opposite: PopupSide = side === 'bottom' ? 'top' : 'bottom';
    if (spaceOf(opposite) > spaceOf(side)) side = opposite;
  }
  const available = Math.max(0, spaceOf(side));

  // 3) 高度收敛：开启后按可用空间压高，面板自己滚动
  let height = measuredHeight;
  if (constrainHeight && measuredHeight > available) {
    height = available;
    panel.style.maxHeight = `${Math.round(height)}px`;
  }

  let top = side === 'bottom' ? anchorBottom + offset : anchorTop - offset - height;
  // 两侧都放不开时贴住视口，宁可压住触发元素也不要溢出屏幕
  top = clamp(top, padding, viewportHeight - height - padding);

  // 4) 横向：按 align 贴边，再夹进视口
  let left = align === 'end' ? anchorRight - measuredWidth : anchorLeft;
  left = clamp(left, padding, viewportWidth - measuredWidth - padding);

  // 展开方向与对齐方式写进 dataset，供 CSS 动画与箭头使用
  panel.dataset.ldPlacement = side;
  panel.dataset.ldAlign = align;
  panel.style.top = `${Math.round(top)}px`;
  panel.style.left = `${Math.round(left)}px`;
}

/** 面板关闭时清掉内联定位，避免残留影响下次布局 */
export function resetPopup(panel: HTMLElement): void {
  panel.style.position = '';
  panel.style.top = '';
  panel.style.left = '';
  panel.style.width = '';
  panel.style.minWidth = '';
  panel.style.maxWidth = '';
  panel.style.maxHeight = '';
  delete panel.dataset.ldPlacement;
  delete panel.dataset.ldAlign;
}
