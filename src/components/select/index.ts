import { html, nothing } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { LdElement } from '../../base.js';
import { FormAssociated } from '../../form.js';
import { positionPopup, resetPopup } from '../../popup.js';
import type { InputSize } from '../input/index.js';

/**
 * 下拉选项组件，需配合 ld-select 使用。
 *
 * @slot - 选项显示文本（未设置 label 属性时生效）
 *
 * @example
 * ```html
 * <ld-option value="beijing" label="北京"></ld-option>
 * ```
 */
export class LdOption extends LdElement {
  /** 选项值 */
  @property({ type: String }) value = '';
  /** 选项显示文本，未设置时取默认插槽文本 */
  @property({ type: String }) label = '';
  /** 是否禁用 */
  @property({ type: Boolean }) disabled = false;

  /** 当前是否被选中（由 ld-select 同步） */
  @property({ type: Boolean, reflect: false }) selected = false;

  /** 获取显示文本 */
  get displayLabel(): string {
    return this.label || (this.textContent ?? '').trim();
  }

  private onClick() {
    if (this.disabled) return;
    this.emit('ld-option-select', { value: this.value });
  }

  render() {
    const classes = [
      'ld-option',
      this.selected ? 'is-selected' : '',
      this.disabled ? 'is-disabled' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return html`
      <div class=${classes} @click=${this.onClick}>
        <span class="ld-option__label">${this.label || html`<slot></slot>`}</span>
        ${this.selected ? html`<ld-icon name="check-line"></ld-icon>` : nothing}
      </div>
    `;
  }
}

/**
 * 下拉选择器组件。
 *
 * 触发器是原生 `<button>`，可以用 Tab 聚焦、Enter/Space/方向键展开，
 * 展开后方向键移动、Enter 选中、Esc 收起。设置 `name` 后参与原生表单提交。
 *
 * @slot - 若干 ld-option
 * @fires ld-change - 选中值变化时触发，detail 为 { value }
 *
 * @example
 * ```html
 * <ld-select placeholder="请选择城市" clearable>
 *   <ld-option value="beijing" label="北京"></ld-option>
 *   <ld-option value="shanghai" label="上海"></ld-option>
 * </ld-select>
 * ```
 */
export class LdSelect extends LdElement {
  static formAssociated = true;

  /** 当前选中的值 */
  @property({ type: String }) value = '';
  /** 占位文本 */
  @property({ type: String }) placeholder = '请选择';
  /** 是否禁用 */
  @property({ type: Boolean, reflect: true }) disabled = false;
  /** 是否可清空 */
  @property({ type: Boolean }) clearable = false;
  /** 尺寸 */
  @property({ type: String }) size: InputSize = 'm';
  /** 原生表单字段名 */
  @property({ type: String }) name = '';
  /** 是否必选（原生约束） */
  @property({ type: Boolean }) required = false;

  /** 下拉面板是否展开 */
  @state() private open = false;
  /** 是否 hover（用于控制清空图标显示） */
  @state() private hovered = false;
  /** 键盘导航高亮的下标 */
  @state() private activeIndex = -1;

  @query('.ld-select__trigger') private trigger?: HTMLButtonElement;

  private form = new FormAssociated(this, {
    getValue: () => (this.value ? this.value : null),
    getValidity: () => (this.required && !this.value ? '请选择一个选项' : null),
    getDefaultValue: () => {
      const attr = this.getAttribute('value');
      return attr ? attr : null;
    },
    onReset: () => {
      this.value = this.getAttribute('value') ?? '';
    },
  });

  connectedCallback() {
    super.connectedCallback();
    document.addEventListener('click', this.onDocumentClick);
    this.form.connect();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('click', this.onDocumentClick);
    window.removeEventListener('resize', this.onViewportChange);
    window.removeEventListener('scroll', this.onViewportChange, true);
    this.form.destroy();
  }

  updated(changed: Map<string, unknown>) {
    this.syncOptions();
    if (changed.has('value')) this.form.sync();
  }

  private onDocumentClick = (e: Event) => {
    if (!this.open) return;
    if (!e.composedPath().includes(this)) {
      this.closePanel();
    }
  };

  /** 本组件直接管辖的选项（排除嵌套 select 里的） */
  get options(): LdOption[] {
    return Array.from(this.querySelectorAll<LdOption>('ld-option')).filter(
      (option) => option.closest('ld-select') === this,
    );
  }

  private syncOptions() {
    for (const option of this.options) {
      option.selected = option.value === this.value && this.value !== '';
    }
  }

  private get selectedOption(): LdOption | undefined {
    return this.options.find((o) => o.value === this.value && this.value !== '');
  }

  private openPanel() {
    if (this.disabled || this.open) return;
    this.open = true;
    // 打开时高亮当前选中项，否则第一个可用项
    const options = this.options;
    const selected = options.findIndex((o) => o.selected);
    this.activeIndex = selected >= 0 ? selected : options.findIndex((o) => !o.disabled);
    // 等面板渲染出来（有了尺寸）再定位
    this.updateComplete.then(() => this.syncPanelPosition());
    window.addEventListener('resize', this.onViewportChange);
    window.addEventListener('scroll', this.onViewportChange, true);
  }

  /** 把面板固定在视口坐标，绕开 overflow 祖先的裁剪 */
  private syncPanelPosition() {
    const panel = this.querySelector<HTMLElement>('.ld-select__panel');
    if (!panel) return;
    if (!this.open || !this.trigger) {
      resetPopup(panel);
      return;
    }
    positionPopup({ trigger: this.trigger, panel });
  }

  private onViewportChange = () => {
    if (this.open) this.syncPanelPosition();
  };

  private closePanel(focusTrigger = false) {
    if (!this.open) return;
    this.open = false;
    this.activeIndex = -1;
    const panel = this.querySelector<HTMLElement>('.ld-select__panel');
    if (panel) resetPopup(panel);
    window.removeEventListener('resize', this.onViewportChange);
    window.removeEventListener('scroll', this.onViewportChange, true);
    if (focusTrigger) this.trigger?.focus();
  }

  private toggleOpen() {
    if (this.disabled) return;
    if (this.open) this.closePanel();
    else this.openPanel();
  }

  private moveActive(delta: number) {
    const options = this.options;
    if (!options.length) return;
    // 跳过禁用项
    let index = this.activeIndex;
    for (let step = 0; step < options.length; step++) {
      index = (index + delta + options.length) % options.length;
      if (!options[index].disabled) break;
    }
    this.activeIndex = index;
  }

  private commitOption(option: LdOption) {
    if (option.disabled) return;
    this.value = option.value;
    this.closePanel(true);
    this.form.sync();
    this.emit('ld-change', { value: this.value });
  }

  private onTriggerKeydown(e: KeyboardEvent) {
    if (this.disabled) return;
    switch (e.key) {
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (this.open && this.activeIndex >= 0) {
          const option = this.options[this.activeIndex];
          if (option) this.commitOption(option);
        } else {
          this.toggleOpen();
        }
        break;
      case 'ArrowDown':
        e.preventDefault();
        if (!this.open) this.openPanel();
        else this.moveActive(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!this.open) this.openPanel();
        else this.moveActive(-1);
        break;
      case 'Home':
        if (!this.open) break;
        e.preventDefault();
        this.activeIndex = 0;
        break;
      case 'End':
        if (!this.open) break;
        e.preventDefault();
        this.activeIndex = this.options.length - 1;
        break;
      case 'Escape':
        if (!this.open) break;
        e.preventDefault();
        e.stopPropagation();
        this.closePanel(true);
        break;
      case 'Tab':
        this.closePanel();
        break;
    }
  }

  private onOptionSelect(e: CustomEvent) {
    e.stopPropagation();
    const { value } = e.detail as { value: string };
    const option = this.options.find((o) => o.value === value);
    if (option) this.commitOption(option);
  }

  private onClear(e: Event) {
    e.stopPropagation();
    this.value = '';
    this.form.sync();
    this.emit('ld-change', { value: '' });
  }

  render() {
    const selected = this.selectedOption;
    const showClear = this.clearable && !this.disabled && !!selected && this.hovered;
    const classes = [
      'ld-select',
      this.size !== 'm' ? `ld-select--${this.size}` : '',
      this.open ? 'is-open' : '',
      this.disabled ? 'is-disabled' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const activeOption = this.activeIndex >= 0 ? this.options[this.activeIndex] : undefined;
    return html`
      <div
        class=${classes}
        @mouseenter=${() => (this.hovered = true)}
        @mouseleave=${() => (this.hovered = false)}
        @ld-option-select=${this.onOptionSelect}
      >
        <button
          type="button"
          class="ld-select__trigger"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded=${this.open ? 'true' : 'false'}
          aria-controls="ld-select-listbox"
          ?disabled=${this.disabled}
          @click=${this.toggleOpen}
          @keydown=${this.onTriggerKeydown}
        >
          <span class=${selected ? 'ld-select__value' : 'ld-select__placeholder'}>
            ${selected ? selected.displayLabel : this.placeholder}
          </span>
          ${
            showClear
              ? html`<ld-icon
                  class="ld-select__clear"
                  name="close-circle-fill"
                  @click=${this.onClear}
                ></ld-icon>`
              : html`<ld-icon class="ld-select__arrow" name="arrow-down-s-line"></ld-icon>`
          }
        </button>
        <div
          class="ld-select__panel"
          id="ld-select-listbox"
          role="listbox"
          aria-activedescendant=${activeOption ? `ld-option-${activeOption.value}` : nothing}
        >
          <slot></slot>
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ld-option': LdOption;
    'ld-select': LdSelect;
  }
}
