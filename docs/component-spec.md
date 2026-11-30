# 组件开发规范

本文件是新增/修改组件时必须遵守的约定，也是贡献者指南。

## 技术约定

- 基于 **Lit 3**（`lit` 包），TypeScript 开发，属性使用 `@property` / `@state` 装饰器；不使用会自动注册标签的 `@customElement`。
- **Light DOM 渲染**：所有组件继承 `src/base.ts` 的 `LdElement`（其 `createRenderRoot` 返回 `this`），不创建 Shadow Root。
- **全局 CSS**：组件样式写在 `src/styles/<组件名>.css`，类名统一以 `ld-` 前缀（如 `.ld-input`、`.ld-tabs__nav`），状态类用 `is-*`（如 `is-active`、`is-disabled`）。组件 TS 文件中**不写任何样式**。
- **设计令牌**：颜色、尺寸、圆角、间距一律引用 `src/styles/tokens.css` 中的 CSS 变量，不硬编码色值，方便使用者覆盖主题。令牌分三层，优先选语义层，其次基础层，最后才是兼容别名（`--ld-color-primary`、`--ld-height-m` 等旧名称，仅为兼容既有组件保留）：
  - 语义层：`--ld-brand-color`、`--ld-bg-color-container`、`--ld-text-color-primary`、`--ld-border-level-2-color`、`--ld-shadow-1`
  - 基础层：`--ld-brand-color-1`~`10`、`--ld-gray-color-1`~`14`、`--ld-size-1`~`16`、`--ld-radius-default`、`--ld-font-size-body-medium` / `--ld-line-height-body-medium`
  - 每个语义令牌在浅色与深色两套里都有定义，因此**不要在组件里写死浅色值**，加了深色值覆盖也要同步改 `[data-ld-theme='dark']` 块。
- **深色模式**：令牌通过 `[data-ld-theme='dark']` 切换，组件不需要任何额外代码即可适配。若组件内出现无法用令牌表达的颜色（如半透明叠加），需在两套主题块中分别给出。
- **插槽机制**：Light DOM 下浏览器不会投影 `<slot>`，基类做了三件事来补齐：
  - 首次渲染前记录使用方写在宿主体内的子节点，渲染后把它们搬进模板里对应的 `<slot>`。`slot` 的默认样式是 `display: contents`，所以搬进去的渲染位置就等于插槽位置，模板照常写 `<slot></slot>` / `<slot name="header"></slot>` 即可。
  - **内容集合是活的**：渲染后往宿主追加节点（`append` / 框架 setState）、删除节点、后加 `slot="xxx"` 都会被 `MutationObserver` 跟踪。使用方删掉的节点不会被基类复活；具名插槽的新增/移除会重新触发 `slottedContentChanged()`。
  - 判断插槽有没有内容用基类方法 `this.slotHasContent(name?)` / `this.slotText(name?)`，它们读的是这份活内容集合，**首次渲染前就是准确的**；不要再用 `slot.assignedNodes()`、`@slotchange` 或 `::slotted()`，这三者在 Light DOM 下全部失效。
  - 需要依据插槽内容派生状态的组件，覆写基类的 `slottedContentChanged()`。它会在每次内容变化后的渲染**之前**调用，因此状态能直接反映在输出里；在里面赋值 `@state` 不会额外触发一轮渲染。
  - 因为内容会被搬进插槽，宿主与内容之间多了一层 `<slot>`，CSS 里请用后代选择器（`.ld-steps--horizontal ld-step`）而不是直接子选择器（`.ld-steps--horizontal > ld-step`）。
  - **不要缓存依赖兄弟顺序的信息**（如“我是第几项”）。节点会被搬进插槽，缓存会在搬移和列表变化后过期；应在使用时按当前顺序实时计算，参见 `LdCollapseItem.effectiveName`。
  - **插槽的语义是「命名锚点」，不是「必填占位」**。三条推论：
    - **按名字匹配，不按位置**。使用方写 `slot="footer"`，模板里就必须有 `<slot name="footer">`；对不上任何插槽名的节点不会被搬走，会留在宿主里、渲染在模板输出**之前**，看起来像“内容跑到卡片外面了”。
    - **它是可选的**。一个锚点都没挂时组件必须照常工作：用 `slotHasContent(name?)` 派生状态（`?hidden`、`hasFooter`、`hasDescription`、`hasContent`），不要假设使用方一定会填。参见 `LdDialog` / `LdDrawer` / `LdAlert` / `LdLoading`。
    - **它是可被消费的**。因为节点真的搬进了 `<slot>`，组件既能用 `slotHasContent()` 改变自身形态（`LdLoading` 有内容才走遮挡模式），也能用 CSS 命中内容（`alert.css` 的 `.ld-alert__content slot > *`）。这两点在 Shadow DOM 的 `::slotted()` 下反而做不到。
  - **纯 lit-html 渲染不需要插槽**：没有自定义元素宿主时，`<slot>` 既不会被投影也不会被基类搬运，写它等于写了一个 `display: contents` 的空元素。插槽只在“使用方在自己的 HTML 里写 `slot="xxx"`”这一形态下有意义。

- 组件标签名：`ld-` 前缀小写短横线命名（如 `ld-date-picker`）。
- 注册方式：`index.ts` 仅导出组件类 / API，不在模块顶层注册。`register.ts` 导出 `registerXxx()`，在函数内部调用 `define('ld-xxx', LdXxx)`（来自 `src/base.ts`，幂等），并先调用内部依赖组件的注册函数。组合组件在同一注册函数内注册全部相关标签。
- 按需入口：`auto.ts` 导入 `style.css`、调用 `registerXxx()`，并重新导出组件类 / API 和注册函数。`style.css` 导入公共样式、内部依赖组件的样式及本组件样式。主入口 `src/index.ts` 只导出 `index.ts` 和 `register.ts`；全量入口 `src/all.ts` 导入每个组件的 `auto.ts`。
- 发布契约：仅 `auto.ts`、`all.ts`、CSS 和全量浏览器包声明为有副作用。不要向主入口、组件实现或注册函数模块添加顶层 DOM 操作、自动注册等副作用，否则会破坏 tree shaking。新增组件后运行 `npm run test:tree-shaking`。
- 每个组件文件末尾补充 `declare global { interface HTMLElementTagNameMap { ... } }` 类型声明。

## API 约定

- 属性用 `@property`，布尔属性 `{ type: Boolean }`，内部状态用 `@state`。
- **事件**：对外事件以 `ld-` 前缀，通过基类 `this.emit('ld-change', { value })` 派发（自动 bubbles + composed）。常用：`ld-change`（值变化）、`ld-click`、`ld-close`、`ld-open`。
- **插槽**：默认插槽放主体内容；命名插槽在 JSDoc 中用 `@slot 名称 - 说明` 标注。使用方按 Shadow DOM 习惯写 `slot="名称"` 即可，投影由基类完成，组件内不要自己搬节点。插槽相关状态见「技术约定 · 插槽机制」。
- 每个组件类必须有 JSDoc：一句话描述 + `@slot`/`@fires` + `@example` html 用法示例。
- 图标一律使用 `<ld-icon name="..."></ld-icon>`（Remix Icon 名称，不带 `ri-` 前缀），禁止内联 SVG。
- 弹出层（下拉、提示等）优先渲染在组件内部；z-index 使用令牌 `--ld-z-popup` 等。
- **会被裁剪的场景用 `src/popup.ts`**：绝对定位的弹层会被最近的 `overflow: hidden/auto` 祖先裁掉（表格、卡片、滚动容器里很常见）。需要时在打开后调用 `positionPopup({ trigger, panel })`，它会把面板改成 `position: fixed` 按视口坐标摆放，并做上下翻转与视口边界收敛；关闭时调用 `resetPopup(panel)` 清掉内联样式。参考 `LdSelect`。
  - 默认 `matchWidth: true`（与触发元素等宽，`ld-select` 的既有契约）。**不需要等宽时显式传 `matchWidth: false`**，此时不写内联宽度，由面板自身 CSS 决定（如 `width: max-content`），函数只负责把它夹进视口。
  - `align: 'start' | 'end'` 控制贴哪一边；`constrainHeight: true` 会把面板压到当前方向的可用空间并写 `max-height`（面板要自己能滚动）；`viewportPadding` 默认 8。
  - 锚点不一定是元素：**光标位置、某个不便于当触发元素的框，用 `anchorRect`**（`{ top, bottom, left, right, width, height }`）。两者都不给会抛 `TypeError`。
  - 函数会写 `data-ld-placement="top|bottom"` 与 `data-ld-align` 到面板上，CSS 可用它们做动画与箭头方向；`resetPopup` 会一并删掉。
  - **祖先元素上的 `transform` / `filter` / `contain: paint` 会成为 `fixed` 后代的包含块**，让 `position: fixed` 相对它而不是视口定位。弹层组件的宿主不要加 `transform`；需要居中请用 `margin` / `inset`，不要用 `translate`。
- **反色浮层用 `--ld-tooltip-bg` / `--ld-tooltip-text`**：不要拿 `--ld-text-primary` 当背景色，它在深色主题下是浅色，会变成白底白字。
- 表单类组件参与原生表单的方式见下节。

## 表单类组件的约定

三种参与原生表单的方式，按组件形态选择：

| 形态                        | 做法                                                                      | 例子                                                      |
| --------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------- |
| 内部有原生输入控件          | 直接把 `name` / `form` / `required` 透传给内部控件                        | `ld-input`、`ld-textarea`                                 |
| 整体是一个可勾选/可选中控件 | 渲染真实 `<input type="checkbox                                           | radio">`（`appearance: none` 后自绘），视觉用相邻元素呈现 | `ld-checkbox`、`ld-radio` |
| 没有原生控件可借            | `static formAssociated = true` + `src/form.ts` 的 `FormAssociated` 辅助类 | `ld-switch`、`ld-select`、`ld-date-picker`                |

必须同时处理：

- **`form.reset()`**：原生 reset 会直接清空内部控件，但组件状态不会跟着变，而 lit 在绑定值未变时会跳过 DOM 更新，导致两者永久不一致。要在 `reset` 监听里显式回写，且**必须推到 `queueMicrotask`**——浏览器是先重置控件、再派发 reset 事件，同步写回会被后续流程覆盖。
- **同名控件只提交一个值**：`ld-radio-group` 要给所有子项下发同一个原生 `name`，否则 FormData 里会出现多条。
- **组禁用不覆盖子项自身禁用**：用单独字段（`inheritedDisabled`）区分，组重新启用后子项的 `disabled` 要原样保留。
- **回车去重**：`keydown` 的 Enter 与浏览器随后派发的原生 `change` 都会到达，按「上次已派发的值相同则跳过」去重；用户再输入时要清掉记录，否则真实改动会被误吞。

## 代码结构

```
src/components/<name>/index.ts    # 组件实现，无自动注册
src/components/<name>/register.ts # 显式注册函数（含内部依赖）
src/components/<name>/auto.ts     # 自动注册与样式入口
src/components/<name>/style.css   # 公共样式 + 依赖样式 + 本组件样式
src/styles/<name>.css            # 组件样式（需加入 src/styles/index.css 的 @import 列表）
```

组合组件放在同一目录（如 tabs 目录内含 `LdTabs`、`LdTab` 两个类，各自注册标签）。

## 参考范例

按钮（`src/components/button/index.ts` + `src/styles/button.css`）与图标（`src/components/icon/index.ts`）是标准范例，新组件请保持一致的代码风格。
