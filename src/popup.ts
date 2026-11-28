/**
 * 弹层定位：把面板固定到视口坐标，绕开 overflow 祖先的裁剪。
 *
 * 绝对定位的面板会被最近的 overflow: hidden/auto 祖先裁掉（表格单元格、
 * 卡片、滚动容器里很常见）。这里改成 position: fixed 并按触发元素的
 * 视口坐标摆放，同时做上下翻转，避免贴边时被视口截断。
 */

export interface PopupPlacement {
  /** 面板与触发元素的间距（px） */
  offset?: number;
  /** 首选方向 */
  prefer?: 'bottom' | 'top';
}

export interface PopupAnchor {
  /** 触发元素 */
  trigger: HTMLElement;
  /** 面板元素 */
  panel: HTMLElement;
}

/**
 * 依据触发元素位置摆放面板。
 * 调用前面板需要已经是可见状态（否则量不到高度）。
 */
export function positionPopup({ trigger, panel }: PopupAnchor, options: PopupPlacement = {}): void {
  const offset = options.offset ?? 4;
  const prefer = options.prefer ?? 'bottom';

  const anchor = trigger.getBoundingClientRect();
  const panelHeight = panel.offsetHeight;
  const panelWidth = panel.offsetWidth;
  const viewportHeight = window.innerHeight;
  const viewportWidth = window.innerWidth;
  // 触发元素本身在视口外（例如容器需要滚动才能看到）：贴到最近的可视边缘，
  // 否则上下翻转会算出视口外的坐标
  const anchorBottom = Math.min(anchor.bottom, viewportHeight);
  const anchorTop = Math.max(anchor.top, 0);

  // 下方空间够不够
  const spaceBelow = viewportHeight - anchorBottom;
  const spaceAbove = anchorTop;
  let placeBelow = prefer === 'bottom';

  if (placeBelow && spaceBelow < panelHeight + offset && spaceAbove > spaceBelow) {
    placeBelow = false;
  } else if (!placeBelow && spaceAbove < panelHeight + offset && spaceBelow > spaceAbove) {
    placeBelow = true;
  }

  let top = placeBelow ? anchorBottom + offset : anchorTop - panelHeight - offset;
  // 上下都放不开时贴住视口（宁可压住触发元素，也不要溢出屏幕）
  const maxTop = viewportHeight - panelHeight - 8;
  if (top > maxTop) top = Math.max(8, maxTop);
  if (top < 8) top = 8;
  // 水平方向默认与触发元素左对齐，超出右边界时贴右边
  let left = anchor.left;
  if (left + panelWidth > viewportWidth) {
    left = Math.max(0, viewportWidth - panelWidth);
  }
  if (left < 0) left = 0;

  // 根据是否翻转决定展开方向（用于动画）
  panel.dataset.ldPlacement = placeBelow ? 'bottom' : 'top';
  panel.style.position = 'fixed';
  panel.style.top = `${Math.round(top)}px`;
  panel.style.left = `${Math.round(left)}px`;
  // fixed 定位后宽度需要显式给，否则百分比无从参照
  panel.style.width = `${Math.round(anchor.width)}px`;
  panel.style.minWidth = `${Math.round(anchor.width)}px`;
}

/** 面板关闭时清掉内联定位，避免残留影响下次布局 */
export function resetPopup(panel: HTMLElement): void {
  panel.style.position = '';
  panel.style.top = '';
  panel.style.left = '';
  panel.style.width = '';
  panel.style.minWidth = '';
  delete panel.dataset.ldPlacement;
}
