import { html } from 'lit';
import { ifDefined } from 'lit/directives/if-defined.js';
import { live } from 'lit/directives/live.js';
import { property, query } from 'lit/decorators.js';
import { LdElement } from '../../base.js';
import { spread } from '../../directives/spread.js';

export type TextareaStatus = '' | 'error' | 'warning';
export type TextareaResize = 'none' | 'vertical' | 'horizontal' | 'both';

/**
 * 多行文本输入框。
 *
 * @fires ld-input - 每次输入时触发，detail 为 { value }
 * @fires ld-change - 失焦时触发，detail 为 { value }
 *
 * @example
 * ```html
 * <ld-textarea placeholder="请输入备注" maxlength="200"></ld-textarea>
 * <ld-textarea autosize rows="2" value="高度随内容自适应"></ld-textarea>
 * ```
 */
export class LdTextarea extends LdElement {
  /** 绑定值 */
  @property({ type: String }) value = '';
  /** 占位文本 */
  @property({ type: String }) placeholder = '';
  /** 默认显示的行数 */
  @property({ type: Number }) rows = 3;
  /** 是否禁用 */
  @property({ type: Boolean }) disabled = false;
  /** 是否只读 */
  @property({ type: Boolean }) readonly = false;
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
  /** 原生表单、校验与自动填充属性 */
  @property({ type: String }) name = '';
  @property({ type: String }) form = '';
  @property({ type: Boolean }) required = false;
  @property({ type: Number }) minlength?: number;
  @property({ type: String }) autocomplete?: string;
  @property({ type: String }) inputmode?: string;
  @property({ type: String }) enterkeyhint?: string;
  /** 高度是否随内容自适应 */
  @property({ type: Boolean }) autosize = false;
  /** 校验状态 */
  @property({ type: String }) status: TextareaStatus = '';
  /** 拖拽调整尺寸的方向 */
  @property({ type: String }) resize: TextareaResize = 'vertical';
  /** 辅助提示文案 */
  @property({ type: String }) tips = '';

  @query('.ld-textarea__inner') private inner?: HTMLTextAreaElement;

  /** 记录初始值，供原生 form.reset() 复原 */
  private defaultValue = '';

  /** 上一次已派发的值，避免 Enter 与原生 change 重复派发同一个值 */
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

  private onFormReset = () => {
    this.lastEmitted = null;
    this.value = this.defaultValue;
  };

  updated(changed: Map<string, unknown>) {
    if (this.inner && (changed.has('value') || changed.has('autosize')) && this.autosize) {
      this.applyAutosize();
    }
  }

  private applyAutosize() {
    const inner = this.inner;
    if (!inner) return;
    inner.style.height = 'auto';
    inner.style.height = `${inner.scrollHeight}px`;
  }

  private onInput(e: Event) {
    const inner = e.target as HTMLTextAreaElement;
    this.lastEmitted = null;
    this.value = inner.value;
    if (this.autosize) this.applyAutosize();
    this.emit('ld-input', { value: this.value });
  }

  private onChange() {
    if (this.lastEmitted === this.value) return;
    this.emitChange();
  }

  private onKeydown(e: KeyboardEvent) {
    // 组合态下的 Enter 用于确认候选词，不应当作提交
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    // Shift+Enter 是换行，不提交
    if (e.shiftKey) return;
    if (this.lastEmitted === this.value) return;
    this.emitChange();
  }

  private emitChange() {
    this.lastEmitted = this.value;
    this.emit('ld-change', { value: this.value });
  }

  render() {
    const classes = [
      'ld-textarea',
      this.status ? `ld-textarea--${this.status}` : '',
      this.disabled ? 'is-disabled' : '',
      this.autosize ? 'is-autosize' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const showFooter = !!this.tips || typeof this.maxlength === 'number';

    return html`
      <div class=${classes}>
        <div class="ld-textarea__box">
          <textarea
            class="ld-textarea__inner"
            ${spread({ autocomplete: this.autocomplete, enterkeyhint: this.enterkeyhint })}
            .value=${live(this.value)}
            placeholder=${this.placeholder}
            rows=${this.rows}
            ?disabled=${this.disabled}
            ?readonly=${this.readonly}
            maxlength=${ifDefined(this.maxlength)}
            name=${ifDefined(this.name || undefined)}
            form=${ifDefined(this.form || undefined)}
            ?required=${this.required}
            minlength=${ifDefined(this.minlength)}
            inputmode=${ifDefined(this.inputmode)}
            style="resize:${this.autosize ? 'none' : this.resize}"
            @input=${this.onInput}
            @change=${this.onChange}
            @keydown=${this.onKeydown}
          ></textarea>
        </div>
        <div class="ld-textarea__footer" ?hidden=${!showFooter}>
          <span class="ld-textarea__tips">${this.tips}</span>
          <span class="ld-textarea__count">
            ${typeof this.maxlength === 'number' ? `${this.value.length}/${this.maxlength}` : ''}
          </span>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ld-textarea': LdTextarea;
  }
}
