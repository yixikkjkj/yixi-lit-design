import { html, nothing } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { LdElement } from '../../base.js';
import { OverlayLifecycle } from '../../overlay.js';

export type DrawerPlacement = 'left' | 'right';

/**
 * 抽屉组件，从屏幕边缘滑出的浮层。
 *
 * 与 `ld-dialog` 共用同一套弹层生命周期：锁定背景滚动、焦点移入、
 * Tab 约束、关闭后还原焦点；多层弹层时 ESC 只关闭最上层。
 *
 * @slot - 抽屉内容
 * @slot footer - 底部操作区
 * @fires ld-open - 打开时触发
 * @fires ld-close - 关闭时触发（遮罩点击 / 关闭图标 / ESC）
 *
 * @example
 * ```html
 * <ld-drawer open title="标题" @ld-close=${...}>
 *   内容
 *   <div slot="footer"><ld-button variant="primary">确定</ld-button></div>
 * </ld-drawer>
 * ```
 */
export class LdDrawer extends LdElement {
  /** 是否打开 */
  @property({ type: Boolean }) open = false;
  /** 标题 */
  @property({ type: String }) title = '';
  /** 滑出方向 */
  @property({ type: String }) placement: DrawerPlacement = 'right';
  /** 抽屉宽度（CSS 长度） */
  @property({ type: String }) size = '320px';
  /** 是否显示遮罩 */
  @property({ type: Boolean }) mask = true;
  /** 点击遮罩是否关闭 */
  @property({ type: Boolean, attribute: 'mask-closable' }) maskClosable = true;
  /** 是否允许 ESC 关闭 */
  @property({ type: Boolean, attribute: 'close-on-esc' }) closeOnEsc = true;

  @state() private hasFooter = false;

  @query('.ld-drawer__panel') private panel?: HTMLElement;

  private overlay = new OverlayLifecycle({
    host: this,
    getPanel: () => this.panel ?? null,
    onRequestClose: () => this.requestClose(),
    isCloseOnEsc: () => this.closeOnEsc,
  });

  protected slottedContentChanged() {
    this.hasFooter = this.slotHasContent('footer');
  }

  disconnectedCallback(): void {
    this.overlay.destroy();
    super.disconnectedCallback();
  }

  updated(changed: Map<string, unknown>) {
    if (!changed.has('open')) return;
    if (this.open && !this.overlay.isOpen) {
      this.overlay.open();
      this.emit('ld-open');
    } else if (!this.open && this.overlay.isOpen) {
      this.overlay.close();
      this.emit('ld-close');
    }
  }

  private onMaskClick() {
    if (this.maskClosable) this.requestClose();
  }

  private requestClose() {
    if (!this.open) return;
    this.open = false;
  }

  render() {
    const panelClasses = [
      'ld-drawer__panel',
      `ld-drawer__panel--${this.placement}`,
      this.open ? 'is-open' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return html`
      <div class="ld-drawer">
        ${
          this.mask
            ? html`<div
                class="ld-drawer__mask ${this.open ? 'is-open' : ''}"
                @click=${this.onMaskClick}
              ></div>`
            : nothing
        }
        <div
          class=${panelClasses}
          style="width:${this.size}"
          role="dialog"
          aria-modal="true"
          aria-hidden=${this.open ? 'false' : 'true'}
          aria-label=${this.title || '抽屉'}
        >
          <div class="ld-drawer__header">
            <span class="ld-drawer__title">${this.title}</span>
            <button
              type="button"
              class="ld-drawer__close"
              aria-label="关闭"
              @click=${this.requestClose}
            >
              <ld-icon name="close-line"></ld-icon>
            </button>
          </div>
          <div class="ld-drawer__body"><slot></slot></div>
          <div class="ld-drawer__footer ${this.hasFooter ? '' : 'is-empty'}">
            <slot name="footer"></slot>
          </div>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ld-drawer': LdDrawer;
  }
}
