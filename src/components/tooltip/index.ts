import { html, nothing } from 'lit';
import { property, state } from 'lit/decorators.js';
import { LdElement } from '../../base.js';

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';
export type TooltipTrigger = 'hover' | 'click';

let tooltipSeq = 0;

/**
 * 文字提示组件，hover、click 或键盘聚焦触发元素时显示气泡。
 *
 * 键盘用户可以 Tab 到触发元素，气泡会展示并通过 `aria-describedby`
 * 与触发元素关联；按 Esc 关闭。
 *
 * @slot - 触发元素
 * @example
 * ```html
 * <ld-tooltip content="提示内容"><ld-button>hover 我</ld-button></ld-tooltip>
 * <ld-tooltip content="点击显示" trigger="click" placement="bottom"><ld-button>点我</ld-button></ld-tooltip>
 * ```
 */
export class LdTooltip extends LdElement {
  /** 提示文本 */
  @property({ type: String }) content = '';
  /** 出现位置 */
  @property({ type: String }) placement: TooltipPlacement = 'top';
  /** 触发方式 */
  @property({ type: String }) trigger: TooltipTrigger = 'hover';
  /** 是否禁用 */
  @property({ type: Boolean }) disabled = false;

  @state() private visible = false;

  private showTimer?: number;
  private readonly tooltipId = `ld-tooltip-${++tooltipSeq}`;

  disconnectedCallback() {
    super.disconnectedCallback();
    this.clearTimer();
    document.removeEventListener('click', this.onDocumentClick, true);
  }

  private clearTimer() {
    if (this.showTimer !== undefined) {
      clearTimeout(this.showTimer);
      this.showTimer = undefined;
    }
  }

  private show() {
    if (this.disabled || !this.content) return;
    this.visible = true;
    this.syncAria();
  }

  private hide() {
    this.visible = false;
    this.syncAria();
  }

  /** 把气泡和触发元素用 aria-describedby 关联起来 */
  private syncAria() {
    for (const child of Array.from(this.querySelectorAll('[data-ld-tooltip-target]'))) {
      child.removeAttribute('data-ld-tooltip-target');
      const ids = (child.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter((id) => id && id !== this.tooltipId);
      if (ids.length) child.setAttribute('aria-describedby', ids.join(' '));
      else child.removeAttribute('aria-describedby');
    }
    if (!this.visible) return;
    const target = this.querySelector<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex]',
    );
    if (!target) return;
    target.setAttribute('data-ld-tooltip-target', '');
    const ids = new Set(
      (target.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean),
    );
    ids.add(this.tooltipId);
    target.setAttribute('aria-describedby', [...ids].join(' '));
  }

  private onMouseEnter = () => {
    if (this.disabled || this.trigger !== 'hover') return;
    this.clearTimer();
    this.showTimer = window.setTimeout(() => this.show(), 100);
  };

  private onMouseLeave = () => {
    if (this.trigger !== 'hover') return;
    this.clearTimer();
    this.hide();
  };

  private onFocusIn = () => {
    if (this.disabled || this.trigger !== 'hover') return;
    this.clearTimer();
    this.show();
  };

  private onFocusOut = (e: FocusEvent) => {
    if (this.trigger !== 'hover') return;
    const next = e.relatedTarget as Node | null;
    if (next && this.contains(next)) return;
    this.hide();
  };

  private onTriggerClick = () => {
    if (this.disabled || this.trigger !== 'click') return;
    if (this.visible) {
      this.hide();
      document.removeEventListener('click', this.onDocumentClick, true);
    } else {
      this.show();
      document.addEventListener('click', this.onDocumentClick, true);
    }
  };

  private onDocumentClick = (e: Event) => {
    if (!this.contains(e.target as Node)) {
      this.hide();
      document.removeEventListener('click', this.onDocumentClick, true);
    }
  };

  private onKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.visible) {
      this.hide();
      document.removeEventListener('click', this.onDocumentClick, true);
    }
  };

  render() {
    const popperClass = ['ld-tooltip__popper', `ld-tooltip__popper--${this.placement}`]
      .filter(Boolean)
      .join(' ');
    return html`
      <span
        class="ld-tooltip"
        @mouseenter=${this.onMouseEnter}
        @mouseleave=${this.onMouseLeave}
        @focusin=${this.onFocusIn}
        @focusout=${this.onFocusOut}
        @click=${this.onTriggerClick}
        @keydown=${this.onKeydown}
      >
        <slot></slot>
        ${
          this.visible && !this.disabled && this.content
            ? html`<span class=${popperClass} role="tooltip" id=${this.tooltipId}>
                <span class="ld-tooltip__arrow"></span>
                <span class="ld-tooltip__content">${this.content}</span>
              </span>`
            : nothing
        }
      </span>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ld-tooltip': LdTooltip;
  }
}
