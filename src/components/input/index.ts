import { html, nothing } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';
import { live } from 'lit/directives/live.js';
import { property, state } from 'lit/decorators.js';
import { LdElement } from '../../base.js';
import { spread } from '../../directives/spread.js';

export type InputSize = 's' | 'm' | 'l';
export type InputStatus = '' | 'error' | 'warning';

/**
 * 输入框组件。
 *
 * @slot prefix - 输入框内前缀内容
 * @slot suffix - 输入框内后缀内容
 * @fires ld-input - 每次输入时触发，detail 为 { value }
 * @fires ld-change - 失焦或按下回车时触发，detail 为 { value }
 * @fires ld-clear - 点击清空按钮时触发
 *
 * @example
 * ```html
 * <ld-input placeholder="请输入" clearable maxlength="20"></ld-input>
 * <ld-input status="error"><span slot="prefix">￥</span></ld-input>
 * ```
 */
export class LdInput extends LdElement {
  /** 绑定值 */
  @property({ type: String }) value = '';
  /** 占位文本 */
  @property({ type: String }) placeholder = '';
  /** 原生 type 属性 */
  @property({ type: String }) type = 'text';
  /** 是否禁用 */
  @property({ type: Boolean }) disabled = false;
  /** 是否只读 */
  @property({ type: Boolean }) readonly = false;
  /** 是否可清空 */
  @property({ type: Boolean }) clearable = false;
  /** 最大输入长度，设置后右下角显示字数统计（非法值按未设置处理） */
  @property({
    converter: {
      fromAttribute: (value: string | null) => {
        if (value === null || value.trim() === '') return undefined;
        const n = Number(value);
        return Number.isFinite(n) && n >= 0 ? n : undefined;
      },
    },
  })
  maxlength?: number;
  /** 原生表单字段名与所属表单 ID */
  @property({ type: String }) name = '';
  @property({ type: String }) form = '';
  /** 原生约束校验 */
  @property({ type: Boolean }) required = false;
  @property({ type: Number }) minlength?: number;
  @property({ type: String }) min?: string | number;
  @property({ type: String }) max?: string | number;
  @property({ type: String }) step?: string | number;
  @property({ type: String }) pattern?: string;
  /** 原生自动填充与软键盘提示 */
  @property({ type: String }) autocomplete?: string;
  @property({ type: String }) inputmode?: string;
  @property({ type: String }) enterkeyhint?: string;
  @property({ type: String }) list?: string;
  /** 尺寸 */
  @property({ type: String }) size: InputSize = 'm';
  /** 校验状态 */
  @property({ type: String }) status: InputStatus = '';

  /** 是否 hover（用于控制清空图标显示） */
  @state() private hovered = false;

  /** 记录初始值，供原生 form.reset() 复原 */
  private defaultValue = '';

  /** 上一次已派发的值，用于避免 Enter 与原生 change 重复派发同一个值 */
  private lastEmitted: string | null = null;

  connectedCallback(): void {
    super.connectedCallback();
    this.defaultValue = this.value;
    this.closest('form')?.addEventListener('reset', this.onFormReset);
  }

  disconnectedCallback(): void {
    this.closest('form')?.removeEventListener('reset', this.onFormReset);
    super.disconnectedCallback();
  }

  /** 原生重置后把受控值同步回默认值，否则 live() 会把旧值写回输入框 */
  private onFormReset = () => {
    this.lastEmitted = null;
    this.value = this.defaultValue;
  };

  protected get inputType(): string {
    return this.type;
  }

  protected onInput(e: Event) {
    const input = e.target as HTMLInputElement;
    // 用户又改了内容：解除上一次派发记录，下一次提交应当正常触发
    this.lastEmitted = null;
    this.value = input.value;
    this.emit('ld-input', { value: this.value });
  }

  private onChange() {
    // 与上一次已经派发过的值相同就不再重复：Enter 提交后失焦、或
    // Enter 紧跟一次原生 change，都会走到这里
    if (this.lastEmitted === this.value) return;
    this.emitChange();
  }

  private onKeydown(e: KeyboardEvent) {
    // 中文等输入法在组合态下按 Enter 是"确认候选词"，不是提交
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    if (this.lastEmitted === this.value) return;
    this.emitChange();
  }

  private emitChange() {
    this.lastEmitted = this.value;
    this.emit('ld-change', { value: this.value });
  }

  protected onClear(e: Event) {
    e.stopPropagation();
    this.lastEmitted = null;
    this.value = '';
    this.emit('ld-clear');
    this.emit('ld-input', { value: '' });
    this.emit('ld-change', { value: '' });
    const input = this.querySelector<HTMLInputElement>('.ld-input__inner');
    input?.focus();
  }

  protected get showClear(): boolean {
    return (
      this.clearable && !this.disabled && !this.readonly && this.value.length > 0 && this.hovered
    );
  }

  private onMouseenter() {
    this.hovered = true;
  }

  private onMouseleave() {
    this.hovered = false;
  }

  protected renderSuffix(): unknown {
    return nothing;
  }

  render() {
    const classes = [
      'ld-input',
      this.size !== 'm' ? `ld-input--${this.size}` : '',
      this.status ? `ld-input--${this.status}` : '',
      this.disabled ? 'is-disabled' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const showCount = typeof this.maxlength === 'number' && this.maxlength >= 0;
    return html`
      <div class=${classes} @mouseenter=${this.onMouseenter} @mouseleave=${this.onMouseleave}>
        <slot name="prefix"></slot>
        <input
          class="ld-input__inner"
          ${spread({
            type: this.inputType,
            step: this.step,
            autocomplete: this.autocomplete,
            enterkeyhint: this.enterkeyhint,
          })}
          .value=${live(this.value)}
          placeholder=${this.placeholder}
          ?disabled=${this.disabled}
          ?readonly=${this.readonly}
          maxlength=${ifDefined(this.maxlength)}
          name=${ifDefined(this.name || undefined)}
          form=${ifDefined(this.form || undefined)}
          ?required=${this.required}
          minlength=${ifDefined(this.minlength)}
          min=${ifDefined(this.min)}
          max=${ifDefined(this.max)}
          pattern=${ifDefined(this.pattern)}
          inputmode=${ifDefined(this.inputmode)}
          list=${ifDefined(this.list)}
          @input=${this.onInput}
          @change=${this.onChange}
          @keydown=${this.onKeydown}
        />
        ${
          this.showClear
            ? html`<ld-icon
                class="ld-input__clear"
                name="close-circle-fill"
                @click=${this.onClear}
              ></ld-icon>`
            : nothing
        }
        ${this.renderSuffix()}
        <slot name="suffix"></slot>
      </div>
      ${
        showCount
          ? html`<div class="ld-input__count">${this.value.length}/${this.maxlength}</div>`
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ld-input': LdInput;
  }
}
