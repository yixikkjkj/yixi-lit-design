import { html, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { LdElement } from '../../base.js';
import { FormAssociated } from '../../form.js';

export type SwitchSize = 's' | 'm';

/**
 * 开关组件。
 *
 * 通过 `ElementInternals` 参与原生表单提交：设置 `name` 后，`<form>` 提交时
 * 会带上 `name=on`（开启）或省略（关闭）；支持 `required` 与 `form.reset()`。
 *
 * @fires ld-change - 状态切换时触发，detail 为 { checked }
 *
 * @example
 * ```html
 * <ld-switch checked></ld-switch>
 * <ld-switch size="s" loading></ld-switch>
 * <form><ld-switch name="notify" checked></ld-switch></form>
 * ```
 */
export class LdSwitch extends LdElement {
  static formAssociated = true;

  /** 是否开启 */
  @property({ type: Boolean, reflect: true }) checked = false;
  /** 是否禁用 */
  @property({ type: Boolean, reflect: true }) disabled = false;
  /** 是否加载中（加载中不可切换） */
  @property({ type: Boolean }) loading = false;
  /** 尺寸 */
  @property({ type: String }) size: SwitchSize = 'm';
  /** 原生表单字段名 */
  @property({ type: String }) name = '';

  /** 是否必选（原生约束） */
  @property({ type: Boolean }) required = false;

  private form = new FormAssociated(this, {
    getValue: () => (this.checked ? 'on' : null),
    getValidity: () => (this.required && !this.checked ? '请开启此项' : null),
    getDefaultValue: () => (this.hasAttribute('checked') ? 'on' : null),
    onReset: () => {
      this.checked = this.hasAttribute('checked');
    },
  });

  connectedCallback(): void {
    super.connectedCallback();
    this.form.connect();
  }

  disconnectedCallback(): void {
    this.form.destroy();
    super.disconnectedCallback();
  }

  private onClick() {
    if (this.disabled || this.loading) return;
    this.checked = !this.checked;
    this.form.sync();
    this.emit('ld-change', { checked: this.checked });
  }

  render() {
    const classes = [
      'ld-switch',
      this.size !== 'm' ? `ld-switch--${this.size}` : '',
      this.checked ? 'is-checked' : '',
      this.disabled ? 'is-disabled' : '',
      this.loading ? 'is-loading' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return html`
      <button
        class=${classes}
        type="button"
        role="switch"
        aria-checked=${this.checked ? 'true' : 'false'}
        aria-disabled=${this.disabled || this.loading ? 'true' : nothing}
        ?disabled=${this.disabled}
        @click=${this.onClick}
      >
        <span class="ld-switch__dot">
          ${
            this.loading
              ? html`<span class="ld-switch__spinner" aria-hidden="true"></span>`
              : nothing
          }
        </span>
      </button>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ld-switch': LdSwitch;
  }
}
