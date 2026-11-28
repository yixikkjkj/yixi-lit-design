import { html, nothing } from 'lit';
import { property } from 'lit/decorators.js';
import { LdElement } from '../../base.js';

export type TabsType = 'line' | 'card';

/**
 * 标签页面板，作为 ld-tabs 的子级使用。
 *
 * @slot - 面板内容
 *
 * @example
 * ```html
 * <ld-tab label="用户管理" name="user">用户管理内容</ld-tab>
 * ```
 */
export class LdTab extends LdElement {
  /** 页签标题 */
  @property({ type: String }) label = '';
  /** 唯一标识，缺省使用在 ld-tabs 中的序号 */
  @property({ type: String }) name = '';
  /** 是否禁用该页签 */
  @property({ type: Boolean }) disabled = false;

  /**
   * 通知父级 ld-tabs 重新渲染导航。
   *
   * 父级的 MutationObserver 只能看到 attribute 变化，直接改 property
   * （`tab.label = 'x'`）不会触发；这里主动通知，让两条路径都能生效。
   */
  protected updated(changed: Map<string, unknown>) {
    if (!changed.has('label') && !changed.has('name') && !changed.has('disabled')) return;
    const tabs = this.closest('ld-tabs') as LdTabs | null;
    if (tabs) tabs.requestUpdate();
  }

  render() {
    return html`<slot></slot>`;
  }
}

/**
 * 标签页组件：读取子级 ld-tab 渲染导航条，仅显示激活面板。
 *
 * 键盘：Tab 只停在激活页签上（roving tabindex），左右方向键切换页签、
 * Home/End 跳到首尾，Enter/Space 等同于点击。
 *
 * @slot - 若干 ld-tab
 * @fires ld-change - 切换页签时触发，detail 为 { name }
 *
 * @example
 * ```html
 * <ld-tabs active="user">
 *   <ld-tab label="用户管理" name="user">用户管理内容</ld-tab>
 *   <ld-tab label="配置管理" name="config">配置管理内容</ld-tab>
 * </ld-tabs>
 * ```
 */
export class LdTabs extends LdElement {
  /** 当前激活页签的 name，缺省为第一个可用页签 */
  @property({ type: String }) active = '';
  /** 页签样式类型 */
  @property({ type: String }) type: TabsType = 'line';

  /** 子级变化时重新渲染导航条 */
  private mo = new MutationObserver((records) => {
    if (
      records.some((record) =>
        record.type === 'attributes'
          ? (record.target as Element).matches('ld-tab') &&
            (record.target as Element).closest('ld-tabs') === this
          : [...record.addedNodes, ...record.removedNodes].some(
              (node) => node instanceof Element && node.matches('ld-tab'),
            ),
      )
    )
      this.requestUpdate();
  });

  connectedCallback() {
    super.connectedCallback();
    this.mo.observe(this, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['label', 'name', 'disabled'],
    });
  }

  disconnectedCallback() {
    this.mo.disconnect();
    super.disconnectedCallback();
  }

  firstUpdated() {
    // 等待子级解析完成后刷新一次导航条
    requestAnimationFrame(() => this.requestUpdate());
  }

  updated() {
    this.syncPanels();
    this.updateInk();
  }

  /** 本容器直接管辖的页签（排除嵌套 tabs 里的） */
  get tabs(): LdTab[] {
    return Array.from(this.querySelectorAll<LdTab>('ld-tab')).filter(
      (tab) => tab.closest('ld-tabs') === this,
    );
  }

  /** 页签的实际 name（缺省用序号） */
  private tabName(tab: LdTab, index: number): string {
    return tab.name || String(index);
  }

  private get activeName(): string {
    const tabs = this.tabs;
    // 显式指定且该页签存在时优先；页签被删除后回退到第一个可用项
    if (this.active && tabs.some((tab, i) => this.tabName(tab, i) === this.active)) {
      return this.active;
    }
    const firstEnabled = tabs.find((tab) => !tab.disabled);
    if (!firstEnabled) return tabs.length ? this.tabName(tabs[0], 0) : '';
    return this.tabName(firstEnabled, tabs.indexOf(firstEnabled));
  }

  private activate(tab: LdTab, name: string) {
    if (tab.disabled || name === this.activeName) return;
    this.active = name;
    this.emit('ld-change', { name });
  }

  private onTabClick(tab: LdTab, name: string) {
    this.activate(tab, name);
  }

  /** 键盘导航：方向键按可用页签移动 */
  private onNavKeydown(e: KeyboardEvent) {
    const tabs = this.tabs;
    if (!tabs.length) return;
    const enabled = tabs.map((tab, index) => ({ tab, index })).filter(({ tab }) => !tab.disabled);
    if (!enabled.length) return;

    const current = enabled.findIndex(
      ({ tab, index }) => this.tabName(tab, index) === this.activeName,
    );
    let next = current;

    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        e.preventDefault();
        next = current < 0 ? 0 : (current + 1) % enabled.length;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        e.preventDefault();
        next = current <= 0 ? enabled.length - 1 : current - 1;
        break;
      case 'Home':
        e.preventDefault();
        next = 0;
        break;
      case 'End':
        e.preventDefault();
        next = enabled.length - 1;
        break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const item = enabled[current >= 0 ? current : 0];
        if (item) this.activate(item.tab, this.tabName(item.tab, item.index));
        return;
      }
      default:
        return;
    }

    const target = enabled[next];
    if (!target) return;
    this.activate(target.tab, this.tabName(target.tab, target.index));
    // 切换后把焦点放到新的激活项上
    requestAnimationFrame(() => {
      const items = this.querySelectorAll<HTMLElement>('.ld-tabs__item');
      items[target.index]?.focus();
    });
  }

  /** 只显示激活的 ld-tab，其余设置 hidden */
  private syncPanels() {
    const active = this.activeName;
    this.tabs.forEach((tab, i) => {
      tab.toggleAttribute('hidden', this.tabName(tab, i) !== active);
    });
  }

  /** 移动激活下划线到当前页签 */
  private updateInk() {
    const ink = this.querySelector<HTMLElement>('.ld-tabs__ink');
    if (!ink) return;
    const item = this.querySelector<HTMLElement>('.ld-tabs__item.is-active');
    if (item) {
      ink.style.left = `${item.offsetLeft}px`;
      ink.style.width = `${item.offsetWidth}px`;
      ink.style.opacity = '1';
    } else {
      ink.style.opacity = '0';
    }
  }

  render() {
    const type = this.type === 'card' ? 'card' : 'line';
    const active = this.activeName;
    const tabs = this.tabs;
    return html`
      <div class="ld-tabs__nav-wrap ld-tabs__nav-wrap--${type}">
        <div
          class="ld-tabs__nav ld-tabs__nav--${type}"
          role="tablist"
          @keydown=${this.onNavKeydown}
        >
          ${tabs.map((tab, i) => {
            const name = this.tabName(tab, i);
            const isActive = name === active;
            const classes = [
              'ld-tabs__item',
              isActive ? 'is-active' : '',
              tab.disabled ? 'is-disabled' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return html`
              <div
                class=${classes}
                role="tab"
                id="ld-tab-${this.id || 'tabs'}-${name}"
                aria-selected=${isActive ? 'true' : 'false'}
                aria-controls="ld-tabpanel-${this.id || 'tabs'}-${name}"
                aria-disabled=${tab.disabled ? 'true' : nothing}
                tabindex=${isActive && !tab.disabled ? '0' : '-1'}
                @click=${() => this.onTabClick(tab, name)}
              >
                ${tab.label}
              </div>
            `;
          })}
          ${type === 'line' ? html`<span class="ld-tabs__ink"></span>` : nothing}
        </div>
      </div>
      <div class="ld-tabs__panels"><slot></slot></div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ld-tabs': LdTabs;
    'ld-tab': LdTab;
  }
}
