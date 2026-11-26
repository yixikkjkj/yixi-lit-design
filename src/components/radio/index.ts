import { html, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
import { LdElement } from '../../base.js';

/**
 * 单选框组件。
 *
 * 内部渲染原生 `<input type="radio">`（`appearance: none` 后自绘），因此原生
 * 表单提交、方向键在同组内切换、label 关联都可以直接使用。
 *
 * @slot - 标签文本
 * @fires ld-change - 选中状态变化时触发，detail 为 { checked }
 *
 * @example
 * ```html
 * <ld-radio value="a">选项 A</ld-radio>
 * <ld-radio-group value="a"><ld-radio value="a">A</ld-radio></ld-radio-group>
 * ```
 */
export class LdRadio extends LdElement {
  /** 是否选中 */
  @property({ type: Boolean, reflect: true }) checked = false;
  /** 是否禁用（自身设置；父级组的禁用另算） */
  @property({ type: Boolean, reflect: true }) disabled = false;
  /** 选项值（在 ld-radio-group 中用于匹配选中项，同时作为原生 value） */
  @property({ type: String }) value = '';
  /** 原生表单字段名（由 ld-radio-group 统一下发，保证同组同名） */
  @property({ type: String }) name = '';
  /** 所属表单 ID */
  @property({ type: String }) form = '';
  /** 是否必选（原生约束） */
  @property({ type: Boolean }) required = false;

  /** 由父级 ld-radio-group 注入的禁用状态 */
  @state() private inheritedDisabled = false;

  /** 实际生效的禁用状态 */
  get effectiveDisabled(): boolean {
    return this.disabled || this.inheritedDisabled;
  }

  /** 供 ld-radio-group 调用 */
  setInheritedDisabled(value: boolean): void {
    this.inheritedDisabled = value;
  }

  /** 记录初始选中状态，供原生 form.reset() 复原 */
  private defaultValue = false;

  connectedCallback(): void {
    super.connectedCallback();
    this.defaultValue = this.checked;
    this.closest('form')?.addEventListener('reset', this.onFormReset);
  }

  disconnectedCallback(): void {
    this.closest('form')?.removeEventListener('reset', this.onFormReset);
    super.disconnectedCallback();
  }

  private onFormReset = () => {
    const restore = () => {
      this.checked = this.defaultValue;
      const input = this.querySelector<HTMLInputElement>('.ld-radio__input');
      if (input) input.checked = this.defaultValue;
    };
    restore();
    queueMicrotask(restore);
  };

  private onInputChange(e: Event) {
    const input = e.target as HTMLInputElement;
    if (this.effectiveDisabled) {
      input.checked = this.checked;
      return;
    }
    if (!input.checked) return;
    this.checked = true;
    this.emit('ld-change', { checked: true });
  }

  protected updated() {
    const input = this.querySelector<HTMLInputElement>('.ld-radio__input');
    // 原生 form.reset() 会清掉 input.checked，lit 在绑定值未变时又会跳过 DOM
    // 更新，所以无条件按组件状态回写
    if (input) input.checked = this.checked;
  }

  render() {
    const disabled = this.effectiveDisabled;
    const classes = ['ld-radio', this.checked ? 'is-checked' : '', disabled ? 'is-disabled' : '']
      .filter(Boolean)
      .join(' ');
    return html`
      <label class=${classes}>
        <input
          class="ld-radio__input"
          type="radio"
          .checked=${this.checked}
          ?disabled=${disabled}
          ?required=${this.required}
          name=${this.name || nothing}
          value=${this.value || nothing}
          form=${this.form || nothing}
          @change=${this.onInputChange}
        />
        <span class="ld-radio__circle" aria-hidden="true">
          <span class="ld-radio__dot"></span>
        </span>
        <span class="ld-radio__label"><slot></slot></span>
      </label>
    `;
  }
}

/**
 * 单选框组，管理一组 ld-radio 的选中值。
 *
 * 组会给所有子项下发同一个原生 `name`，因此原生 `<form>` 提交时只带一个值，
 * 且方向键可以在同组内切换选中项。
 *
 * @slot - 若干 ld-radio
 * @fires ld-change - 选中值变化时触发，detail 为 { value }
 *
 * @example
 * ```html
 * <ld-radio-group value="a">
 *   <ld-radio value="a">选项 A</ld-radio>
 *   <ld-radio value="b">选项 B</ld-radio>
 * </ld-radio-group>
 * ```
 */
export class LdRadioGroup extends LdElement {
  /** 当前选中的值 */
  @property({ type: String }) value = '';

  /** 是否整组禁用 */
  @property({ type: Boolean, reflect: true }) disabled = false;

  /** 原生表单字段名，下发给所有子项 */
  @property({ type: String }) name = '';
  /** 所属表单 ID */
  @property({ type: String }) form = '';
  /** 是否必选（原生约束） */
  @property({ type: Boolean }) required = false;

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('ld-change', this.onChildChange as EventListener);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener('ld-change', this.onChildChange as EventListener);
  }

  updated() {
    this.syncChildren();
  }

  /** 本组直接管辖的单选框（排除嵌套组里的） */
  get radios(): LdRadio[] {
    return Array.from(this.querySelectorAll<LdRadio>('ld-radio')).filter(
      (radio) => radio.closest('ld-radio-group') === this,
    );
  }

  private syncChildren() {
    for (const radio of this.radios) {
      radio.checked = radio.value === this.value && this.value !== '';
      radio.setInheritedDisabled(this.disabled);
      // 同组共用一个原生 name，未显式指定时用宿主上的 name
      if (this.name && !radio.name) radio.name = this.name;
    }
  }

  private onChildChange = (e: CustomEvent) => {
    const target = e.target as LdRadio;
    if (!(target instanceof LdRadio)) return;
    if (target.closest('ld-radio-group') !== this) return;
    e.stopPropagation();
    this.value = target.value;
    this.syncChildren();
    this.emit('ld-change', { value: this.value });
  };

  render() {
    return html`<div class="ld-radio-group"><slot></slot></div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ld-radio': LdRadio;
    'ld-radio-group': LdRadioGroup;
  }
}
