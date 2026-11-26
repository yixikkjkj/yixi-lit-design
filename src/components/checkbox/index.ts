import { html, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
import { LdElement } from '../../base.js';

/**
 * 复选框组件。
 *
 * 内部渲染原生 `<input type="checkbox">`（`appearance: none` 后自绘），因此
 * 原生表单提交、键盘操作（Space）、label 关联、`:checked` 状态都可以直接使用。
 *
 * @slot - 标签文本
 * @fires ld-change - 勾选状态变化时触发，detail 为 { checked }
 *
 * @example
 * ```html
 * <ld-checkbox value="a">选项 A</ld-checkbox>
 * <ld-checkbox indeterminate>半选状态</ld-checkbox>
 * <form><ld-checkbox name="agree" value="yes" required>同意</ld-checkbox></form>
 * ```
 */
export class LdCheckbox extends LdElement {
  /** 是否勾选 */
  @property({ type: Boolean, reflect: true }) checked = false;
  /** 是否半选状态 */
  @property({ type: Boolean, reflect: true }) indeterminate = false;
  /** 是否禁用（自身设置；父级组的禁用另算） */
  @property({ type: Boolean, reflect: true }) disabled = false;
  /** 选项值（在 ld-checkbox-group 中用于汇总，同时作为原生 value） */
  @property({ type: String }) value = '';
  /** 原生表单字段名 */
  @property({ type: String }) name = '';
  /** 所属表单 ID */
  @property({ type: String }) form = '';
  /** 是否必选（原生约束） */
  @property({ type: Boolean }) required = false;

  /** 由父级 ld-checkbox-group 注入的禁用状态，与自身 disabled 分开记录 */
  @state() private inheritedDisabled = false;

  /** 实际生效的禁用状态 */
  get effectiveDisabled(): boolean {
    return this.disabled || this.inheritedDisabled;
  }

  /** 供 ld-checkbox-group 调用 */
  setInheritedDisabled(value: boolean): void {
    this.inheritedDisabled = value;
  }

  /** 记录初始勾选状态，供原生 form.reset() 复原 */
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

  /**
   * 原生 form.reset() 会先重置控件、再派发 reset 事件，事件处理完浏览器可能
   * 还会再走一遍重置。因此把同步推到下一个任务，确保最终状态以组件为准。
   */
  private onFormReset = () => {
    const restore = () => {
      this.checked = this.defaultValue;
      this.indeterminate = false;
      const input = this.querySelector<HTMLInputElement>('.ld-checkbox__input');
      if (input) {
        input.checked = this.defaultValue;
        input.indeterminate = false;
      }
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
    this.checked = input.checked;
    if (this.checked) this.indeterminate = false;
    this.emit('ld-change', { checked: this.checked });
  }

  protected updated() {
    const input = this.querySelector<HTMLInputElement>('.ld-checkbox__input');
    if (!input) return;
    // indeterminate 是 DOM 属性，没有对应 HTML attribute，必须每次写入
    input.indeterminate = this.indeterminate;
    // 原生 form.reset() 会直接清掉 input.checked，而 lit 在绑定值未变时会跳过
    // DOM 更新，所以这里无条件按组件状态回写一次
    input.checked = this.checked;
  }

  render() {
    const disabled = this.effectiveDisabled;
    const classes = [
      'ld-checkbox',
      this.checked ? 'is-checked' : '',
      this.indeterminate ? 'is-indeterminate' : '',
      disabled ? 'is-disabled' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return html`
      <label class=${classes}>
        <input
          class="ld-checkbox__input"
          type="checkbox"
          .checked=${this.checked}
          ?disabled=${disabled}
          ?required=${this.required}
          name=${this.name || nothing}
          value=${this.value || nothing}
          form=${this.form || nothing}
          @change=${this.onInputChange}
        />
        <span class="ld-checkbox__box" aria-hidden="true">
          ${
            this.checked && !this.indeterminate
              ? html`<ld-icon name="check-line"></ld-icon>`
              : nothing
          }
          ${this.indeterminate ? html`<span class="ld-checkbox__dash"></span>` : nothing}
        </span>
        <span class="ld-checkbox__label"><slot></slot></span>
      </label>
    `;
  }
}

/**
 * 复选框组，管理一组 ld-checkbox 的勾选值。
 *
 * 组的 `disabled` 只影响子项呈现，不会覆盖子项自己设置的 `disabled`：
 * 组重新启用后，子项自身的禁用状态原样保留。
 *
 * @slot - 若干 ld-checkbox
 * @fires ld-change - 勾选值变化时触发，detail 为 { value: string[] }
 *
 * @example
 * ```html
 * <ld-checkbox-group value="a,b">
 *   <ld-checkbox value="a">选项 A</ld-checkbox>
 *   <ld-checkbox value="b">选项 B</ld-checkbox>
 * </ld-checkbox-group>
 * ```
 */
export class LdCheckboxGroup extends LdElement {
  /** 勾选的值数组（属性形式接收逗号分隔字符串） */
  @property({
    converter: {
      fromAttribute: (value: string | null) => (value ? value.split(',').filter(Boolean) : []),
      toAttribute: (value: string[]) => value.join(','),
    },
  })
  value: string[] = [];

  /** 是否整组禁用 */
  @property({ type: Boolean, reflect: true }) disabled = false;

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

  /** 本组直接管辖的复选框（排除嵌套组里的） */
  get checkboxes(): LdCheckbox[] {
    return Array.from(this.querySelectorAll<LdCheckbox>('ld-checkbox')).filter(
      (checkbox) => checkbox.closest('ld-checkbox-group') === this,
    );
  }

  private syncChildren() {
    for (const checkbox of this.checkboxes) {
      checkbox.checked = this.value.includes(checkbox.value);
      // 只写"继承禁用"，不动子项自身的 disabled
      checkbox.setInheritedDisabled(this.disabled);
    }
  }

  private onChildChange = (e: CustomEvent) => {
    const target = e.target as LdCheckbox;
    if (!(target instanceof LdCheckbox)) return;
    if (target.closest('ld-checkbox-group') !== this) return;
    e.stopPropagation();
    const set = new Set(this.value);
    if (target.checked) {
      set.add(target.value);
    } else {
      set.delete(target.value);
    }
    this.value = Array.from(set);
    this.emit('ld-change', { value: this.value });
  };

  render() {
    return html`<div class="ld-checkbox-group"><slot></slot></div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ld-checkbox': LdCheckbox;
    'ld-checkbox-group': LdCheckboxGroup;
  }
}
