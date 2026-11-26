/**
 * 弹层生命周期管理（Dialog / Drawer 共用）。
 *
 * 解决的几个问题：
 * - 滚动锁：多层弹层同时打开时，必须等最后一层关闭才恢复滚动，所以用引用计数。
 * - ESC：多层弹层时只关闭最上层，而不是所有层同时响应。
 * - 焦点：打开时把焦点移进面板，关闭时还原到打开前的元素。
 * - 焦点约束：Tab / Shift+Tab 在面板内循环，不会跑到背景内容上。
 */

/** 当前锁住滚动的弹层集合；计数归零时才真正恢复。 */
const scrollLockOwners = new Set<Element>();
let savedBodyOverflow = '';
let savedBodyPaddingRight = '';

/** 已打开的弹层栈，栈顶响应 ESC。 */
const openStack: OverlayLifecycle[] = [];

function acquireScrollLock(owner: Element): void {
  if (scrollLockOwners.has(owner)) return;
  if (scrollLockOwners.size === 0) {
    const body = document.body;
    savedBodyOverflow = body.style.overflow;
    savedBodyPaddingRight = body.style.paddingRight;
    // 隐藏滚动条会让内容横向跳动，补上等宽内边距
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      const current = parseFloat(getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${current + scrollbarWidth}px`;
    }
  }
  scrollLockOwners.add(owner);
}

function releaseScrollLock(owner: Element): void {
  if (!scrollLockOwners.delete(owner)) return;
  if (scrollLockOwners.size === 0) {
    document.body.style.overflow = savedBodyOverflow;
    document.body.style.paddingRight = savedBodyPaddingRight;
  }
}

/** 面板内可聚焦的元素 */
const FOCUSABLE =
  'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
  'select:not([disabled]), textarea:not([disabled]), iframe, object, embed, ' +
  '[contenteditable], [tabindex]:not([tabindex="-1"])';

function focusableWithin(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) =>
      !el.hasAttribute('disabled') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      // 过滤掉 display:none / visibility:hidden 的
      el.offsetParent !== null,
  );
}

export interface OverlayOptions {
  /** 宿主元素 */
  host: HTMLElement;
  /** 取面板元素（焦点陷阱的边界） */
  getPanel: () => HTMLElement | null;
  /** 请求关闭（ESC / 点击遮罩） */
  onRequestClose: () => void;
  /** 是否允许 ESC 关闭 */
  isCloseOnEsc: () => boolean;
}

export class OverlayLifecycle {
  private opened = false;
  private previousActive: HTMLElement | null = null;
  private readonly host: HTMLElement;
  private readonly options: OverlayOptions;

  constructor(options: OverlayOptions) {
    this.options = options;
    this.host = options.host;
  }

  get isOpen(): boolean {
    return this.opened;
  }

  /** 打开：锁滚动、入栈、移入焦点 */
  open(): void {
    if (this.opened) return;
    this.opened = true;
    this.previousActive =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    acquireScrollLock(this.host);
    openStack.push(this);
    document.addEventListener('keydown', this.onKeydown, true);
    // 等本轮渲染结束，面板已经是可见状态再移焦点
    requestAnimationFrame(() => this.focusInitial());
  }

  /** 关闭：解锁、出栈、还原焦点 */
  close(): void {
    if (!this.opened) return;
    this.opened = false;
    releaseScrollLock(this.host);
    const index = openStack.indexOf(this);
    if (index >= 0) openStack.splice(index, 1);
    document.removeEventListener('keydown', this.onKeydown, true);
    this.restoreFocus();
  }

  /** 组件卸载时调用，确保不留下全局副作用 */
  destroy(): void {
    this.close();
  }

  /** 把焦点移进面板：优先第一个可聚焦元素，否则面板本身 */
  focusInitial(): void {
    if (!this.opened) return;
    const panel = this.options.getPanel();
    if (!panel) return;
    const focusable = focusableWithin(panel);
    const target = focusable[0] ?? panel;
    if (target === panel && !panel.hasAttribute('tabindex')) {
      panel.setAttribute('tabindex', '-1');
    }
    target.focus({ preventScroll: true });
  }

  private restoreFocus(): void {
    const previous = this.previousActive;
    this.previousActive = null;
    if (!previous) return;
    // 打开它的触发元素可能已经不在文档里
    if (!previous.isConnected) return;
    previous.focus({ preventScroll: true });
  }

  private onKeydown = (event: KeyboardEvent): void => {
    if (!this.opened) return;
    // 只有栈顶弹层处理按键
    if (openStack[openStack.length - 1] !== this) return;

    if (event.key === 'Escape') {
      if (!this.options.isCloseOnEsc()) return;
      event.preventDefault();
      event.stopPropagation();
      this.options.onRequestClose();
      return;
    }

    if (event.key === 'Tab') {
      const panel = this.options.getPanel();
      if (!panel) return;
      const focusable = focusableWithin(panel);
      if (!focusable.length) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const inside = panel.contains(active);

      if (event.shiftKey) {
        if (!inside || active === first) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    }
  };
}
