import { LitElement } from 'lit';

/** 判断一个子节点是否算“使用方写的内容”（空白文本与注释不算） */
function isMeaningful(node: Node): boolean {
  if (node.nodeType === Node.COMMENT_NODE) return false;
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').trim().length > 0;
  }
  return true;
}

/** 是否可能是使用方写的节点：忽略模板标记用的注释节点 */
function isCandidate(node: Node): boolean {
  return node.nodeType !== Node.COMMENT_NODE;
}

/** 内容节点写入的插槽名，没有 `slot` 属性即为默认插槽 */
function slotNameOf(node: Node): string {
  return node.nodeType === Node.ELEMENT_NODE ? ((node as Element).getAttribute('slot') ?? '') : '';
}

/** 插槽是否直接属于该宿主（中间不跨过其它自定义元素） */
function isOwnSlot(host: HTMLElement, slot: Element): boolean {
  let parent = slot.parentElement;
  while (parent && parent !== host) {
    if (parent.tagName.includes('-')) return false;
    parent = parent.parentElement;
  }
  return parent === host;
}

/**
 * 组件基类：使用 Light DOM 渲染（不创建 Shadow Root），
 * 样式全部由全局 CSS 提供，使用者可以自行覆盖。
 *
 * Light DOM 下浏览器不会投影 `<slot>`：组件模板渲染出的节点会被追加到宿主
 * 原有子节点之后，使用方写的内容反而留在包裹元素外面。基类把使用方写在宿主
 * 体内的节点搬进模板里对应的 `<slot>`（`slot` 的默认样式是 `display: contents`，
 * 搬入后的渲染位置就等于插槽所在位置），让模板里的 `<slot>` 在 Light DOM 下
 * 也能正常参与布局。
 *
 * 具名插槽按内容节点上的 `slot="name"` 属性匹配，写法与 Shadow DOM 一致；
 * 对不上任何插槽的节点保持原位，交给使用方自己接管。
 *
 * ## 内容集合是活的
 *
 * 内容集合不是“首次渲染前拍一张快照”，而是一直跟着宿主的实际子节点变化：
 *
 * - 渲染后往宿主追加节点（`append` / `appendChild` / 框架的 setState）会被收进集合，
 *   并搬进对应插槽；
 * - 使用方删除节点后不会被基类“复活”；
 * - 后加 `slot="footer"` 这类具名内容同样会被识别。
 *
 * 区分“使用方删的”与“lit 重建模板时顺带丢的”只靠一个判定：节点被移除后
 * `parentNode` 是否为 `null`。使用方 `remove()` / `innerHTML = ''` 会让节点彻底
 * 脱离文档（`null`），此时从集合里剔除；而 lit 换用结构不同的模板时会移除自己
 * 创建的节点，使用方的节点仍挂在那个已经脱离文档的旧插槽上（非 `null`），
 * 因此保留下来并在下一次同步时接回新插槽。
 *
 * 判断插槽有没有内容一律基于这份内容集合，因此在首次渲染之前就是准确的，
 * 不需要像 Shadow DOM 那样等 `slotchange` 事件。子类覆写
 * `slottedContentChanged()` 即可基于插槽内容推导自己的状态；内容集合每次变化
 * 都会再次调用它。
 */
export class LdElement extends LitElement {
  /** 使用方写在宿主体内的节点（公开用 Set 便于增删） */
  private __ldContent = new Set<Node>();
  /** 内容集合的版本号，用于判断是否需要重新通知子类 */
  private __ldVersion = 0;
  /** 已经通知过子类的版本号 */
  private __ldNotifiedVersion = -1;
  /** 上一次渲染后属于 lit 的直属子节点，用于把“使用方新增”与“lit 重建”区分开 */
  private __ldLitNodes = new Set<Node>();
  private __ldObserver: MutationObserver | null = null;
  private __ldCaptured = false;

  createRenderRoot(): this {
    this.__ldCaptureContent();
    return this;
  }

  connectedCallback(): void {
    // 采集必须赶在 Lit 往宿主里追加模板节点之前
    this.__ldCaptureContent();
    this.__ldObserve();
    super.connectedCallback();
  }

  disconnectedCallback(): void {
    this.__ldObserver?.disconnect();
    this.__ldObserver = null;
    super.disconnectedCallback();
  }

  /** 首次采集：此时宿主里只有使用方写的内容，不会有模板节点 */
  private __ldCaptureContent(): void {
    if (this.__ldCaptured) return;
    this.__ldCaptured = true;
    for (const node of Array.from(this.childNodes)) {
      if (isCandidate(node)) this.__ldAddContent(node);
    }
  }

  private __ldAddContent(node: Node): void {
    if (this.__ldContent.has(node)) return;
    this.__ldContent.add(node);
    this.__ldVersion++;
  }

  private __ldObserve(): void {
    if (this.__ldObserver) return;
    this.__ldObserver = new MutationObserver((records) => this.__ldHandleMutations(records));
    // 只关心内容增删；属性变化由各个插槽名的判断在同步时按需处理
    this.__ldObserver.observe(this, { childList: true, subtree: true });
  }

  private __ldHandleMutations(records: MutationRecord[]): void {
    let changed = false;
    for (const record of records) {
      for (const node of Array.from(record.removedNodes)) {
        if (!this.__ldContent.has(node)) continue;
        // 使用方删除：节点彻底脱离文档。lit 重建模板时旧节点仍挂在旧插槽上。
        if (node.parentNode === null) {
          this.__ldContent.delete(node);
          this.__ldVersion++;
          changed = true;
        }
      }
      for (const node of Array.from(record.addedNodes)) {
        if (this.__ldContent.has(node)) continue;
        // lit 自己渲染出来的直属节点不算使用方内容
        if (this.__ldLitNodes.has(node)) continue;
        const parent = node.parentNode;
        if (parent === this) {
          this.__ldAddContent(node);
          changed = true;
        } else if (parent instanceof HTMLSlotElement && isOwnSlot(this, parent)) {
          // 使用方直接往插槽里塞节点
          this.__ldAddContent(node);
          changed = true;
        }
      }
    }
    if (changed) this.requestUpdate();
  }

  /** 把观察器里排队的记录立刻处理掉（渲染前保证集合是最新的） */
  private __ldFlush(): void {
    const records = this.__ldObserver?.takeRecords();
    if (records?.length) this.__ldHandleMutations(records);
  }

  protected performUpdate(): void {
    this.__ldFlush();
    // 插槽状态要在渲染之前算好，渲染之后再补会把改动丢进已经结束的更新周期
    if (this.__ldNotifiedVersion !== this.__ldVersion) {
      this.__ldNotifiedVersion = this.__ldVersion;
      this.slottedContentChanged();
    }
    super.performUpdate();
    // lit 自己的节点变动不需要处理，丢弃以免被误判成使用方内容
    this.__ldObserver?.takeRecords();
    // 每次更新后重新对齐：render() 换用结构不同的模板时，旧节点连带插槽里的
    // 内容会一起被 Lit 清掉，这里负责把它们接回新模板的插槽
    this.__ldSyncSlots();
    this.__ldSnapshotLitNodes();
  }

  /** 记录本次渲染由 lit 产出的直属子节点 */
  private __ldSnapshotLitNodes(): void {
    const next = new Set<Node>();
    for (const node of Array.from(this.childNodes)) {
      if (!this.__ldContent.has(node)) next.add(node);
    }
    this.__ldLitNodes = next;
  }

  /**
   * 插槽内容就位或变化后调用，先于本次渲染执行。
   * 子类覆写它来派生依赖插槽内容的状态，替代 Shadow DOM 下的 `slotchange`。
   */
  protected slottedContentChanged(): void {}

  /** 取某个插槽元素，`name` 为空表示默认插槽 */
  protected getSlot(name = ''): HTMLSlotElement | null {
    for (const slot of this.querySelectorAll('slot')) {
      if ((slot.getAttribute('name') ?? '') !== name) continue;
      if (isOwnSlot(this, slot)) return slot;
    }
    return null;
  }

  /** 某个插槽里是否有内容 */
  protected slotHasContent(name = ''): boolean {
    return this.__ldContentOf(name).some(isMeaningful);
  }

  /** 某个插槽里的纯文本内容（已去掉首尾空白） */
  protected slotText(name = ''): string {
    return this.__ldContentOf(name)
      .map((node) => node.textContent ?? '')
      .join('')
      .trim();
  }

  /** 使用方写进某个插槽的原始节点 */
  private __ldContentOf(name: string): Node[] {
    return Array.from(this.__ldContent).filter((node) => slotNameOf(node) === name);
  }

  /**
   * 把使用方的节点搬进对应的插槽。
   *
   * 位置已经正确的节点不会被动，避免无谓的 DOM 抖动打断输入焦点。
   */
  private __ldSyncSlots(): void {
    if (!this.__ldContent.size) return;

    const slots = Array.from(this.querySelectorAll('slot')).filter((slot) => isOwnSlot(this, slot));
    if (!slots.length) return;

    const named = new Map<string, HTMLSlotElement>();
    let defaultSlot: HTMLSlotElement | null = null;
    for (const slot of slots) {
      const name = slot.getAttribute('name') ?? '';
      if (name === '') {
        defaultSlot ??= slot;
      } else if (!named.has(name)) {
        named.set(name, slot);
      }
    }

    // 按内容顺序分组，保证同一插槽内的先后关系与使用方书写顺序一致
    const groups = new Map<HTMLSlotElement, Node[]>();
    for (const node of Array.from(this.__ldContent)) {
      // 兜底：彻底脱离文档的节点不再接入
      if (node.parentNode === null && !node.isConnected) {
        this.__ldContent.delete(node);
        continue;
      }
      const name = slotNameOf(node);
      const target = name === '' ? defaultSlot : (named.get(name) ?? null);
      if (!target) continue;
      const group = groups.get(target);
      if (group) {
        group.push(node);
      } else {
        groups.set(target, [node]);
      }
    }

    for (const [slot, nodes] of groups) {
      const current = Array.from(slot.childNodes).filter((node) => nodes.includes(node));
      const settled =
        current.length === nodes.length && current.every((node, index) => node === nodes[index]);
      if (settled) continue;
      for (const node of nodes) {
        slot.appendChild(node);
      }
    }
  }

  /**
   * 向组件外部派发一个可冒泡的自定义事件。
   * 约定事件名以 `ld-` 开头，例如 `ld-change`。
   */
  protected emit<T = unknown>(type: string, detail?: T): boolean {
    return this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }
}

/** 注册自定义元素，避免重复注册报错。 */
export function define(tag: string, ctor: CustomElementConstructor): void {
  if (!customElements.get(tag)) {
    customElements.define(tag, ctor);
  }
}
