import { html, nothing } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { LdElement } from '../../base.js';
import { OverlayLifecycle } from '../../overlay.js';

export type DialogTheme = '' | 'info' | 'success' | 'warning' | 'danger';

const THEME_ICONS: Record<string, string> = {
  info: 'information-fill',
  success: 'checkbox-circle-fill',
  warning: 'error-warning-fill',
  danger: 'close-circle-fill',
};

/**
 * 对话框组件，居中弹出的模态浮层。
 *
 * 打开时会锁定背景滚动、把焦点移入对话框、并约束 Tab 在内部循环；
 * 关闭后焦点回到打开前的元素。多层对话框同时打开时，ESC 只关闭最上层，
 * 滚动锁在最后一层关闭时才释放。
 *
 * @slot - 对话框正文
 * @slot footer - 底部操作区
 * @fires ld-open - 打开时触发
 * @fires ld-close - 关闭时触发（遮罩点击 / 关闭图标 / ESC）
 *
 * @example
 * ```html
 * <ld-dialog open title="删除确认" width="420px">
 *   删除后不可恢复，确定继续吗？
 *   <div slot="footer">
 *     <ld-button>取消</ld-button>
 *     <ld-button variant="primary">确定</ld-button>
 *   </div>
 * </ld-dialog>
 * ```
 */
export class LdDialog extends LdElement {
  /** 是否打开 */
  @property({ type: Boolean }) open = false;
  /** 标题 */
  @property({ type: String }) title = '';
  /** 标题前的语义图标 */
  @property({ type: String }) theme: DialogTheme = '';
  /** 对话框宽度（CSS 长度） */
  @property({ type: String }) width = '480px';
  /** 是否显示关闭图标 */
  @property({ type: Boolean, attribute: 'show-close' }) showClose = true;
  /** 是否显示遮罩（只能通过 property 关闭，`mask="false"` 仍表示 true） */
  @property({ type: Boolean }) mask = true;
  /** 点击遮罩是否关闭 */
  @property({ type: Boolean, attribute: 'mask-closable' }) maskClosable = true;
  /** 是否允许 ESC 关闭 */
  @property({ type: Boolean, attribute: 'close-on-esc' }) closeOnEsc = true;

  @state() private hasFooter = false;

  @query('.ld-dialog__panel') private panel?: HTMLElement;

  private overlay = new OverlayLifecycle({
    host: this,
    getPanel: () => this.panel ?? null,
    onRequestClose: () => this.requestClose(),
    isCloseOnEsc: () => this.closeOnEsc,
  });

  protected slottedContentChanged() {
    this.hasFooter = this.slotHasContent('footer');
  }

  connectedCallback(): void {
    super.connectedCallback();
  }

  disconnectedCallback(): void {
    this.overlay.destroy();
    super.disconnectedCallback();
  }

  updated(changed: Map<string, unknown>) {
    if (!changed.has('open')) return;
    // 首次渲染时 changed 里也包含 open（前值为 undefined），因此
    // `<ld-dialog open>` 这种初始就打开的情况同样会走完整生命周期。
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

  private get showHeader(): boolean {
    return !!this.title || !!this.theme || this.showClose;
  }

  render() {
    const panelClasses = [
      'ld-dialog__panel',
      this.theme ? `ld-dialog__panel--${this.theme}` : '',
      this.open ? 'is-open' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return html`
      <div class="ld-dialog">
        ${
          this.mask
            ? html`<div
                class="ld-dialog__mask ${this.open ? 'is-open' : ''}"
                @click=${this.onMaskClick}
              ></div>`
            : nothing
        }
        <div
          class=${panelClasses}
          style="width:${this.width}"
          role="dialog"
          aria-modal="true"
          aria-hidden=${this.open ? 'false' : 'true'}
          aria-label=${this.title || '对话框'}
        >
          <div class="ld-dialog__header" ?hidden=${!this.showHeader}>
            ${
              this.theme
                ? html`<ld-icon
                    class="ld-dialog__icon"
                    name=${THEME_ICONS[this.theme] ?? THEME_ICONS.info}
                  ></ld-icon>`
                : nothing
            }
            <span class="ld-dialog__title">${this.title}</span>
            ${
              this.showClose
                ? html`<button
                    type="button"
                    class="ld-dialog__close"
                    aria-label="关闭"
                    @click=${this.requestClose}
                  >
                    <ld-icon name="close-line"></ld-icon>
                  </button>`
                : nothing
            }
          </div>
          <div class="ld-dialog__body"><slot></slot></div>
          <div class="ld-dialog__footer" ?hidden=${!this.hasFooter}>
            <slot name="footer"></slot>
          </div>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ld-dialog': LdDialog;
  }
}
