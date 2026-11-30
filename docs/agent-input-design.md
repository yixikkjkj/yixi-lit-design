# AgentInput 设计讨论稿

面向「与模型对话的输入框」的组件设计。本文先横向比对现有方案的真实实现，再给出职责划分、数据契约、输入契约与分阶段实现路径。

状态：讨论稿，未开始实现。文中 DSH 相关结论来自对本机 DeepSeek Harness 客户端产物的源码级阅读（`@deepseek-ai/dsh-client-ui-conversation` / `-input-trigger` / `-model-selection` / `-attachment` / `-commands` 等包），开源方案结论来自各仓库源码，出处见 §10。

---

## 1. 结论先行

1. **文本基座用 Lexical contenteditable，chip 是真实的原子节点。** 这不是为了视觉，而是为了让 chip **能被指向**：hover 图片 chip 弹预览、点文件 chip 开侧栏、右键出菜单——textarea 的文字层必须置顶才能输入，所以它上面永远不可能有行内元素的事件。`decorate()` 返回 `null`，chip 由 `createDOM()` 用 Light DOM + 全局 CSS 建，不引入 React。理由与体积见 §3.2。
2. **`text` 是唯一真相，附件、引用、命令是它的平行投影。** 提交载荷固定为 `{ text, attachments[], references[], command?, model, effort, mode }`，从第一天就定死：换渲染层不换 API。DSH 的 `snapshotDraft(text, occurrences, commandToken, quotes)` 就是这个形状。
3. **触发菜单（@ / / / 模型）是一个可复用原子组件**，而不是三套。DSH 用一个 `Menu` 原语同时承载命令、引用、模型、模式；assistant-ui 也把 mention 与 slash 收敛成「一个 trigger，两种行为」。
4. **职责必须切在「UI 状态机」与「数据供给」之间。** 组件不做上传、不拉模型列表、不遍历文件系统，全部走 provider 接口。

若只能用一句话概括这次调研的教训：**看起来是一个输入框，实际上是一个「编辑器 + 一个键盘仲裁器」。** 键盘事件必须先被菜单仲裁，再落到编辑器。

**代价要提前说清楚**：DSH 为此维护了两份文本——`detectText`（每个 chip 占 1 个 `U+FFFC`）与 `clipboardText`（chip 展开成文本），外加一张双向偏移表（§2.2）。这是 B 路线绕不开的成本，换来的是 chip 可交互。

---

## 2. 现有方案怎么做的

### 2.1 横向对照

| 方案                  | 文本基座                                                | 行内 chip                    | 数据交给模型                                 | 附件位置                     | 模型/模式位置                       |
| --------------------- | ------------------------------------------------------- | ---------------------------- | -------------------------------------------- | ---------------------------- | ----------------------------------- |
| **DSH**               | Lexical contenteditable                                 | ✅ 原子 `DecoratorNode`      | 序列化后的纯文本 + 硬编码 chip 文本          | 卡片内、文本上方 64px 横条   | 工具栏左侧模式 chip + 右侧模型 chip |
| assistant-ui          | `<textarea>`（默认）/ Lexical（可选）                   | 两档：默认无，开启后原子节点 | 字符串内联 directive `:type[label]{name=id}` | 输入区上方 chip 行           | 由 `Action` 插槽自定                |
| Vercel ai-elements    | shadcn `<textarea>`                                     | ❌ 完全没有                  | `onSubmit({text, files})` 双通道             | `PromptInputHeader` 行内上方 | `PromptInputSelect`（通用下拉）     |
| Ant Design X `Sender` | antd `TextArea`（默认）/ `SlotTextArea` contenteditable | 两档                         | `(message: string, slotConfig[], skill)`     | `Sender.Header` 折叠面板     | `footer` 插槽                       |
| LibreChat             | 原生 `<textarea>`                                       | ❌ 独立 tray 行              | `text` + `files: Map` + `composerItems`      | 文本上方 tray                | `@` 菜单切换模型（不插入文本）      |
| Tiptap / Lexical 原生 | ProseMirror / Lexical                                   | ✅ 原子 node                 | 需自行序列化                                 | —                            | —                                   |

**两条路线泾渭分明**：凡是要求行内原子 chip 的（DSH、AntD slot 模式、Tiptap、Lexical）都引入了富文本引擎；凡是不引入的（ai-elements、LibreChat、AntD 默认）都把附件放到独立的 chip 行。**本项目已选前者**（理由见 §3.2：chip 需要独立的鼠标事件），因此下面的 DSH 拆解就是最主要的参考。

### 2.2 DSH 的实现细节（最有参考价值）

在我看过的方案里，DSH 是唯一同时实现了「行内高亮文本引用」与「原子 chip」两种形态的，正好可以对照拆开看：

**双坐标系。** `$composerLayout()` 同时产出两份文本：

- `detectText`：每个 chip 占 **1 个** `U+FFFC`（OBJECT REPLACEMENT CHARACTER），给触发检测和光标偏移用；
- `clipboardText`：每个 chip 展开成它自己的文本（`chip.getTextContent()`），给剪贴板、持久化、提交用。

两段文本之间靠 `segments` 表的 `detectStart/detectLength` 与 `clipboardStart/clipboardLength` 双向换算（`detectOffsetOfClipboardOffset` / `$detectOffsetOfPoint`）。这是整套设计的成本核心：**只要允许行内原子，就必须维护两张偏移表**，且每次编辑、撤销、粘贴后都要重算。

**三类节点，职责不同。**

- `TextRefNode`（继承 TextNode）：**只是给纯文本加高亮**。靠 `TEXT_REF_RE = /(^|\s)([/@])([\w-]+)/g` 加路径正则 `PATH_TOKEN_RE` 扫描，命中词表（lexicon）才着色。所以「看起来是 chip」的 `@src/foo.ts` 在模型里就是普通文本。
- `ReferenceChipNode`（DecoratorNode，`isKeyboardSelectable()` 返回 false，`createDOM` 设 `contenteditable=false`）：从菜单里挑中后才创建，携带 `{source, ref, label, appearance, clipboardText}`，提交时由 owner 的 `codec.serialize` 展开。
- `CommandChipNode`：`/` 命令被「认领」后粘在首行首位的原子 chip，带 `claim`。删除参数不影响 claim；`registerCommandChipSeat` 会把它从非首位释放回普通文本（`$releaseChip`）。

**键盘仲裁。** 一层 `arbitrate(key, composing)` 返回 `pass | consumed | pick-highlighted`，编辑器只处理 `pass`：

```
up/down   → consumed（菜单移动高亮）
escape    → consumed（关闭菜单，不落值）
tab/⇧tab  → pick-highlighted / 关闭
enter     → 有高亮则 pick，无高亮则落到 submit
```

**IME。** 三重判定 + 一个宽限窗口：

```js
isComposingEvent(e, recentlyComposing) = e.isComposing || e.keyCode === 229 || recentlyComposing()
// compositionend 之后 composingUntil = Date.now() + 10
```

那 10ms 是给「部分浏览器在 `compositionend` 之后立刻补一个 `keydown Enter`、此时 `isComposing` 已是 false」的兜底。这个坑我们一定会撞上。

**附件。** 图片 64×64 圆角缩略图横条、文件 240×64 卡片（名称/大小、进度条、失败红边框 + 重试），移除按钮 `opacity: 0` 悬浮显示，`@media (hover: none)` 下常显。全部是「卡片内、文本上方」的一条 rail。

**发送位。** 一个位置两态：`running && draft 为空` 时是 Stop，否则是 Send。忙碌时按钮文案直接写出投递模式（`Queue message` / `Steer message`）。`sending` 阶段保持满色 + 转圈而不是置灰，避免「已点但没反应」的观感。

**其他值得抄的细节**：`.scroll` 是卡片里**唯一**的滚动容器（14 行封顶），placeholder 是绝对定位的独立元素（因为 contenteditable 的 `:empty` 不可靠）；工具栏 `container-type: inline-size` + `@container` 做窄容器降级；Escape 双击（默认 500ms）停止生成。

### 2.3 开源方案里真正值得抄的

- **assistant-ui**：`aria-activedescendant` 挂在**输入框**上而不是 listbox 上，且只在菜单打开时挂；`isCompositionKey = isComposing || keyCode === 229`；附件协议 `add() → PendingAttachment`、`send() → CompleteAttachment`，`add()` 可以是 async generator 直接吐进度；`compositionRef` 显式修「浏览器丢了 compositionend 卡住」；插入 chip + 尾随空格打 `history-merge` 标签让撤销一步到位；发送失败把消息**回填**到输入框并标记 `incomplete`。
- **ai-elements**：`accept / maxFiles / maxFileSize` 在入口校验，抛**类型化错误码**（`max_files` / `max_file_size` / `accept`）而不是文案；空输入框按 Backspace 删最后一个附件；`onSubmit` 前先 `reset()` 再异步转 base64，避免转换期间用户输入被吞。
- **Ant Design X**：`header`（附件面板）/ `prefix` / `footer`（模型模式行）/ `suffix`（发送）这套分区几乎就是我们要的骨架；`keyLockRef`——Enter 提交后锁到 `keyup` 或 `compositionend` 才解锁，专治 IME 确认键双提交。
- **LibreChat**：`keyup` + 「只在位置 0」的极简触发检测，代价是 `/` 不能出现在句中；`pasteLongTextAsFile` 把超长粘贴转成文件 chip。
- **Tiptap / Lexical**：查询用 Decoration（高亮）、结果用 node（原子），两者分离；`canInsertTextBefore()/canInsertTextAfter()` 返回 `false` 是一行代码解决「打字并进 chip」；Escape 必须**始终**派发一个 metadata-only 的 exit 事务，否则事务映射错乱。

### 2.4 交互层面的共识（来自 Cursor / Copilot / Claude / Codex / ChatGPT / WorkBuddy）

- 附件永远在**卡片内、文本上方**，不放侧栏。
- `@` 提及应当是**带稳定身份的对象 + 一个文本投影**，否则改名就断、复制就丢（Cursor 社区有过「复制 prompt 后 `@file` 提及消失」的报障，说明 chip 是对象、纯文本投影是单独一层）。
- Send/Stop 是**同一个座位变形**，不是两个按钮。
- 上下文占用正在统一成**环 + 明细面板**，不是一个数字。
- 忙碌时 Enter 的行为必须显式（queue / steer），并且**按钮文案要说出它将要做什么**。
- WorkBuddy 的「引用 + 可附注」、模型列表标注**成本倍率 + 能力标签**，是这里最好的两个回答。

---

## 3. 职责划分

### 3.1 组件负责 / 不负责

| 组件负责（UI 状态机）        | 组件不负责（provider 供给） |
| ---------------------------- | --------------------------- |
| 文本、光标、选区、撤销       | 文件上传与存储              |
| 附件/引用的**展示**与增删    | 文件系统遍历、目录列举      |
| 触发检测、菜单开合、键盘仲裁 | 命令目录的内容与执行        |
| 序列化成载荷、提交生命周期   | 模型目录、能力、计费        |
| 锁定/禁用/忙碌态、错误提示   | 会话持久化、历史消息        |
| 尺寸、换行、滚动、聚焦策略   | 消息真实发送与重试策略      |

**判据**：凡是「需要网络、需要知道业务语义、需要在两个组件间共享」的，都出去。

### 3.2 文本基座：已定 B（contenteditable + 原子 chip）

最初推荐的 A（透明 textarea + 背板高亮层）被否掉，理由成立：**textarea 的文字层必须置顶才能接收输入，因此它上面不可能有任何"行内元素"的鼠标事件**。hover 一张图片 chip 弹出预览、点一个文件 chip 打开侧栏、右键一个引用 chip 出菜单——这三件事在 A 里全部做不到，因为指针永远打在 textarea 上。

所以只要 chip 需要"被指向"，就必须让 chip 成为真实的、可接收事件的 DOM 节点。这直接把路线锁到 B。

|                              | A. textarea + 背板 | **B. contenteditable + 原子 chip（已选）** | C. textarea + 独立行 |
| ---------------------------- | ------------------ | ------------------------------------------ | -------------------- |
| 行内 chip 视觉               | 仅底色（无图标）   | ✅ 完整 chip                               | ❌                   |
| chip 上 hover / click / 右键 | **不可能**         | ✅                                         | —                    |
| 原子删除                     | ❌ 逐字删          | ✅                                         | —                    |
| 依赖                         | 0                  | Lexical                                    | 0                    |
| 偏移换算                     | 不需要             | **两张偏移表**                             | 不需要               |
| 与"轻量库"定位               | ✅                 | 已接受代价                                 | ✅                   |

**内核选 Lexical，不自研。** 已核实的事实：

- 纯 vanilla 可用，`createEditor()` + `editor.setRootElement()`，不依赖 React（[Quick Start (Vanilla JS)](https://lexical-7wc1a6i3x-fbopensource.vercel.app/docs/getting-started/quick-start)）。
- `DecoratorNode.decorate()` **可以返回 `null`**，改由 `createDOM()` / `updateDOM()` 直接建 DOM——这正是我们要的：chip 用 Light DOM + 全局 CSS，不引入 React portal（[Decorators 文档](https://lexical.dev/docs/concepts/decorators)：「A `DecoratorNode` can return `null` from `decorate()` and do its visible work in `createDOM()` and `updateDOM()`」）。

### 3.3 骨架验证结论（已在真实浏览器跑通，31/31）

`my/lexical-spike.ts` + `my/lexical-spike-test.mjs` 是这次讨论的验证产物，用 CDP 驱动真实键盘/鼠标/IME 事件。它推翻了三条我原先的书面判断：

**① 只装 `lexical` 核心不行——打字会全部丢失。**
核心只 `dispatch` 而不 `register` `CONTROLLED_TEXT_INSERTION_COMMAND` / `DELETE_*` / `INSERT_PARAGRAPH`；真正的执行者在 `@lexical/plain-text` 的 `registerPlainText()` 里。不注册它时，`editor.isEditable()` 仍返回 `true`、`contenteditable` 也正常，但**任何输入都被静默丢弃**，没有任何报错。这是整次验证里最值得记的一条：它的失败方式是完全静默的。

**② `@lexical/history` 是必需品，不是优化项。**
不装时 `UNDO_COMMAND` 完全无效（实测：撤销前后文本一致）。我原先写的「先不装、自己兜住」不成立——`registerPlainText` 并不提供撤销。1 秒合并窗口只是它顺带的效果。

**③ Lexical 不会替你设 `contenteditable`。**
`setEditable(true)` 只改内部标志位，不碰 DOM。必须由应用层显式写 `root.setAttribute('contenteditable', 'true')`，否则同样表现为「可聚焦、无报错、输入丢失」。

**实测体积**（production，含 lit，gzip）：

| 组合                                     | raw      | gzip        |
| ---------------------------------------- | -------- | ----------- |
| 只有 `lexical` 核心                      | 178.5 KB | **56.7 KB** |
| 核心 + `plain-text`                      | 203.0 KB | **64.3 KB** |
| 核心 + `plain-text` + `history`          | 211.4 KB | **67.2 KB** |
| 完整骨架（含 LdElement + 工具栏 + chip） | 237 KB   | **75.5 KB** |

所以真实的增量是 **约 67 KB gzip**，比 bundlephobia 单包数字（69.4 KB）还低——因为它已含 lit 的复用部分被摊薄。`@lexical/utils` 不是必需（骨架没装它也能跑），`@lexical/html`/`clipboard` 会随 `plain-text` 传递进来但可被 tree-shake 掉大部分。

**依赖策略**：`lexical` 进 `dependencies`（**已定**：不放 peer，见 §8），只允许 `ld-agent-input` 的 `auto.ts` import 它；`test:tree-shaking` 要加一条断言——除 `agent-input` 外任何按需入口的产物不得出现 Lexical 特征串。

**骨架已证实的其他事实**（每条都有对应测试）：

- 编辑器根放在模板内的普通 div 上时，`LdElement` 的手动投影**不会**碰它；用户写的 `slot="toolbar-start"` 正常搬进锚点，两者互不干扰。
- Lexical **会**在根元素上写内联样式（`user-select: text; white-space: pre-wrap; word-break: break-word`），所以**模板里绝不要给这个元素绑 `style=`**——Lit 下次更新会覆盖掉它们。
- 软换行是 `<br>`，不是新段落：Shift+Enter 后 `p` 仍是 1 个。判断"有没有内容"不能数段落。
- chip 的 DOM 文本是 `label`（`button.ts`），模型文本是 `ref`（`src/button.ts`）——**双坐标真实存在**，且不需要 `U+FFFC` 占位符（那是 DSH 的 Lexical 补丁思路，我们用 `getTextContent()` 投影即可）。
- 真实 `mouseenter` / `click` 能命中 chip（这正是选 B 的全部理由）；同一坐标重复 `mouseMoved` 不会再次触发 `mouseenter`，测试要先把指针移开。
- Lit 再渲染（改属性）不会重建编辑器根，`setRootElement` 的引用保持不变。

**CSS 基线结论对 B 同样有效**（因为工具栏和菜单的定位问题没变）：本库在引入 `@layer` 后基线是 Chrome 99 / Safari 15.4 / Firefox 97（见 `.workbuddy/memory/MEMORY.md`「CSS 层叠层」）。`@container`（Chrome 105 / Safari 16）、`field-sizing`（123）、anchor positioning（125）都在线外，`:has()` 的 Chrome 侧也不达标——**四项都不能用**：窄容器降级靠 `ResizeObserver`，菜单定位靠已有的 `src/popup.ts`。DSH 的工具栏降级依赖 `@container`、模型菜单依赖 anchor positioning，这两段 CSS 直接搬过来会静默失效。

### 3.4 `src/popup.ts` 升级（已完成，21/21 通过）

原有实现只够 `ld-select` 用：强制 `width = trigger.width`、只有上下翻转、没有对齐、没有高度收敛、锚点只能是元素。触发菜单需要的能力逐条补齐，**并且 `ld-select` 的既有契约一个都没破**：

| 参数              | 用途                                                                       | 默认                 |
| ----------------- | -------------------------------------------------------------------------- | -------------------- |
| `matchWidth`      | 是否需要与等宽。`false` 时不写内联宽度，交给面板 CSS（`max-content` 之类） | `true`（保持旧行为） |
| `align`           | `'start'` 贴左 / `'end'` 贴右                                              | `'start'`            |
| `constrainHeight` | 按当前方向可用空间写 `max-height`，面板自己滚动                            | `false`              |
| `viewportPadding` | 与视口边缘的最小距离                                                       | `8`                  |
| `anchorRect`      | 直接用一块矩形当锚点，**不需要触发元素**                                   | —                    |

另外产出 `data-ld-placement` / `data-ld-align` 到面板上，供 CSS 做动画与箭头方向；`resetPopup` 一并清理。

**验证方式**：`my/popup-check.mjs`（CDP + 真实 `getBoundingClientRect()`），21 条断言覆盖等宽/翻转/贴边/裁剪/小视口/`anchorRect`/`resetPopup`/缺锚点抛错。`my/popup-probe.ts` 直接 import `src/popup.ts` 驱动新参数。

**升级中发现的一个真实陷阱**：祖先元素上的 `transform` / `filter` / `contain: paint` 会成为 `fixed` 后代的**包含块**，让 `position: fixed` 相对它而不是视口定位——测试页一开始用 `translate(-50%,-50%)` 居中，面板就被整体偏移了。这条已写入 `docs/component-spec.md`：弹层组件的宿主不要加 `transform`，需要居中用 `margin` / `inset`。

---

## 4. 数据契约

### 4.1 输入（属性 / provider）

```ts
/** 附件：组件只管展示，生命周期由 host 的回调驱动 */
interface LdAgentAttachment {
  id: string;
  name: string;
  size?: number;
  /** 预览图 URL（图片才有） */
  thumbnail?: string;
  kind: 'file' | 'image';
  status: 'queued' | 'uploading' | 'ready' | 'error';
  /** 0–1，status=uploading 时有效 */
  progress?: number;
  /** status=error 时的原因码，映射到组件内置文案 */
  errorCode?: 'too-large' | 'too-many' | 'type' | 'network';
}

/** 引用：文本里的一段 span，offset/length 相对提交时的 text（即 clipboardText） */
interface LdAgentReference {
  source: string; // 'file' | 'folder' | 'image' | 'session' | …
  ref: string; // 稳定身份，不是展示名
  label: string; // 展示名
  offset: number; // ← 相对 text，不是相对 detectText
  length: number;
  invalid?: boolean; // 文件已改名/删除 → 删除线
}
```

**`offset/length` 的定义必须钉死在一份文本上。** B 路线内部有两份（`detectText` 每 chip 占 1 个 `U+FFFC`；`clipboardText` chip 展开成文本），对外只暴露后者——即 `ld-submit` 里同时给出的 `text`。host 拿 `text.slice(offset, offset + length)` 必须能切到那段引用本身。**这条要写成断言测试**，否则 chip 一多就会偏。（DSH 的 `occurrences[].offset` 就是 `clipboardStart`。）

```ts
/** 候选来源：@ 菜单的每一组 */
interface LdAgentMentionSource {
  name: string; // 'file' | 'folder' | 'session'
  trigger: '@' | '/';
  /** 返回该组候选；signal 必须尊重，切换 query 会 abort 上一次 */
  candidates(query: string, signal: AbortSignal): Promise<LdAgentCandidate[]>;
  /** 需要二级下钻（目录）时返回面包屑 */
  drill?(value: string): Promise<{ crumbs: string[]; items: LdAgentCandidate[] }>;
}
```

模型与思考：沿用 DSH 的形状，**思考等级是模型的属性，不是全局配置**：

```ts
interface LdAgentModel {
  id: string;
  label: string;
  provider: { id: string; label: string };
  reasoning?: {
    defaultEffort?: string; // 未设置时显示「默认」
    efforts: { id: string; name: string }[]; // low / medium / high …
  };
  /** 能力标签，缺失时由 host 自己提示而不是静默失败 */
  caps?: ('vision' | 'tools')[];
}
```

### 4.2 输出（事件）

```ts
// 提交
this.emit('ld-submit', {
  text: string,                     // 已 trim，chip 已投影成文本（clipboardText）
  attachments: LdAgentAttachment[], // 只有 status='ready' 的
  references: LdAgentReference[],
  command?: { name: string; token: string; args: string },
  quotes?: { text: string; offset: number; length: number }[],
  model: { id: string; provider: string; effort?: string },
  mode: string,
});

this.emit('ld-stop');                       // 点击 Stop
this.emit('ld-input', { text });            // 每次输入
this.emit('ld-attachment-add', { files: File[] });
this.emit('ld-attachment-remove', { id });
this.emit('ld-model-change', { model, effort });
this.emit('ld-mode-change', { mode });
this.emit('ld-reference-activate', { source, ref });       // 点 chip
this.emit('ld-reference-context-menu', { source, ref, x, y }); // 右键 chip
```

**关键决策：`references` 与 `text` 同时给。** host 不必再解析一遍，而组件也不必知道 `@src/a.ts` 在业务上意味着什么。这与 DSH 的 `snapshotDraft` 一致。

**`text` 用的是 `clipboardText`，不是内部 `detectText`。** chip 会被展开成它自己那段文本（例如 `@src/a.ts`），所以 `text` 可以直接给人读、可以存进历史、也可以贴进任何一个不支持 chip 的地方。内部那个带 `U+FFFC` 的 `detectText` **永远不对外**。

`ld-submit` 里**还应该带上 `occurrences` 之外的两样东西**，P0 就要定，否则后面加不上：

- `quotes?: { text: string; offset: number; length: number }[]` —— 引用模型输出的片段（P3）；
- `command` 的 `args` —— `/plan 先做 A 再做 B` 里的 `先做 A 再做 B`，DSH 用 `argsAfter(draft, claim.token)` 切出来。**不要指望 host 自己切**，因为 token 的尾随空格规则由编辑器决定。

### 4.3 状态机

```
idle ──enter/click──> submitting ──host accepted──> sending ──ok──> idle
  │                        │                            │
  │                        └──refused/error──> idle      └──error──> idle（draft 保留）
  └──stop──> stopping ──> idle
```

- `submitting`：等待 host 接受，编辑器与附件 rail 只读，Send 显示进度；
- `sending`：host 已接受，**只有此时**才清空草稿、附件、撤销历史——一次性事务，避免「已发出但草稿还在」或反之；
- 失败一律回到 `idle` 且草稿与附件原样保留（assistant-ui 与 DSH 都是这么做的，这是信任问题不是技术问题）。

---

## 5. 输入契约（键盘 / 粘贴 / 拖放）

### 5.1 键盘

| 键                  | 空闲                            | 菜单打开                                      | 生成中                         |
| ------------------- | ------------------------------- | --------------------------------------------- | ------------------------------ |
| `Enter`             | 提交                            | 有高亮 → 落值；无高亮 → 提交                  | queue 或 steer（按偏好）       |
| `Shift+Enter`       | 换行                            | 换行（不落值）                                | 换行                           |
| `Ctrl/⌘+Enter`      | 提交（与 Enter 相反的投递模式） | 同左                                          | 另一种投递模式                 |
| `↑` / `↓`           | 光标移动，**跳过 chip**         | 移动高亮，**环回**                            | 同空闲                         |
| `Tab` / `Shift+Tab` | 正常聚焦                        | `Tab` 落值或下钻，`Shift+Tab` 关闭菜单        | —                              |
| `Escape`            | —                               | 关闭菜单，**不落值**                          | `Esc Esc`（默认 500ms 内）停止 |
| `Backspace`         | 空文本时删最后一个附件          | 已下钻 → 返回上一级；紧邻 chip → 先"点亮"再删 | —                              |

**Backspace 的两段式**（DSH 的做法）：光标紧贴 chip 时第一次 Backspace 只给 chip 加高亮（`data-selected`），第二次才真正删除。一次删除不可逆的东西手感太差。`registerCommandChipSelection` 那套 `keyWithoutDeletion` 判定就是为此存在的。

**IME 铁律**（三条都要，缺一条就会在中文输入法下复发）：

1. 判定用 `e.isComposing || e.keyCode === 229`，不能只看 `isComposing`（Safari 不报）；
2. `compositionend` 之后保留 **10ms 宽限窗口**，期间到达的 Enter 一律视为确认候选词；
3. 组合态期间**不关闭**菜单（Lexical 的 `closeUnlessComposing`），组合结束后无匹配再关。

**仲裁先于编辑。** 所有按键先过 `arbitrate(key, composing)`，返回 `consumed` 就地 `preventDefault`，只有 `pass` 才落到编辑器的默认行为。这样菜单和「提交」不会互相抢键。

**同一份判定要给「发送按钮」和「aria」。** 忙碌时按钮文案必须写出 `Queue message` / `Steer message`，否则用户不知道 Enter 会做什么。

### 5.2 粘贴与拖放

| 输入                              | 行为                                                   | 依据                                                                                 |
| --------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| 粘贴 `File[]`（截图、文件管理器） | 全部转成附件，**阻止默认**插入                         | DSH `clipboardFiles`；ai-elements 的 `addAttachmentOnPaste`                          |
| 同时有文件与文本                  | 文件走附件、文本走插入，两者都保留                     | DSH 先 intake 文件再 `pasteText`                                                     |
| 粘贴超长文本                      | 超过阈值（建议 10 000 字）转成 `.txt` 附件并提示可还原 | ChatGPT / LibreChat 的 `pasteLongTextAsFile`                                         |
| 焦点不在输入框时粘贴文件          | 落到「最近一次持有焦点的」AgentInput                   | DSH 的 document-level paste route                                                    |
| 拖放文件到卡片                    | 整卡高亮 + 遮罩提示，松手即加                          | DSH `DropOverlay`（`pointer-events: none` 让 drag 事件继续冒泡）                     |
| 拖放目录                          | 浏览器能读到 `webkitGetAsEntry` 才接受，否则拒绝并提示 | ← 这条**不建议进 P0**，目录语义与后端强相关                                          |
| 粘贴到 chip 上                    | 落到 chip 之后，而不是覆盖 chip                        | Lexical 默认行为，但需在 chip 的 `canInsertTextBefore/After` 里显式返回 `false` 兜住 |

**阈值与上限必须是属性不是常量**：`max-files` / `max-file-size` / `max-images`，并且**在入口校验、抛类型化错误码**（`too-large` / `too-many` / `type`），由组件映射成文案。校验失败时**整批拒绝**而不是部分接受——部分接受会让用户以为都加上了。

### 5.3 无障碍

- 输入区 `role="textbox"` + `aria-multiline="true"`；`aria-haspopup` / `aria-expanded` 只在菜单可用时挂。**注意 contenteditable 不会自动获得这些语义**，必须手写。
- 菜单打开时 `aria-activedescendant` 挂在**输入框**上（不是 listbox），这是 assistant-ui 与社区一致的做法。
- chip 需要 `role="option"` 语义吗？——**不需要**。chip 是内容不是控件，读屏应读到它的 `label` 文本（DSH 用 `title`）。可交互的 chip 应额外给 `aria-label`，否则读屏只念一串文件名。
- 附件 rail 是 `role="list"`，每项带 `aria-label="附件名，大小，状态"`；移除按钮必须有 `aria-label`（`opacity: 0` 的元素仍需可聚焦、`:focus-visible` 时可见）。
- `Send` 禁用时**不挂 tooltip**（DSH 明确这么处理）——禁用元素上的提示读屏拿不到，是噪音。
- 字数/上下文占比这类读数放在 `aria-live="polite"` 的独立节点，不要跟着输入实时播报。

---

## 6. 组件拆分

按现有约定（`src/components/<name>/`，`ld-` 前缀，Light DOM，样式在 `src/styles/<name>.css`）：

### 6.0 版式分区

```
┌─ .ld-agent-input__card ─────────────────────────────────┐
│ [notice / 提示条，可选]                                  │
│ ┌─ __rail（附件行，仅在有附件时渲染）──────────────────┐ │
│ │ [img 64²] [file 240×64] [file 240×64]  …            │ │
│ └──────────────────────────────────────────────────────┘ │
│ ┌─ __scroll（唯一滚动容器，14 行封顶）─────────────────┐ │
│ │ __input[contenteditable]                             │ │
│ │   <p>看下这段 <chip @src/a.ts> 和 <chip 图片> 的差异  │ │
│ │ __placeholder（绝对定位，仅空草稿时显示）             │ │
│ └──────────────────────────────────────────────────────┘ │
│ ┌─ __toolbar ──────────────────────────────────────────┐ │
│ │ [+] [模式 chip]        …      [模型 chip] [Send/Stop]│ │
│ └──────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────┘
        ↑ __menu 绝对定位在 card 之上（bottom: calc(100% + 4px)）
```

**两条必须照抄 DSH 的结构决策**：

1. **只有 `__scroll` 滚动**，contenteditable 在里面按内容增高。行数上限落在这个盒子上（`max-height`），不是编辑器上。这避免了"外层滚 + 内层滚"的双滚动条。
2. **placeholder 是绝对定位的独立元素**，不是 `:empty::before`。contenteditable 的空态判定不可靠（有 `<p><br></p>` 这种），且 DSH 的 `[data-composer-composing] + .placeholder { visibility: hidden }` 是给 IME 留的位置。

工具栏左「+ / 模式」、右「模型 / 发送」的分工是 DSH 与 WorkBuddy 共有的排法：**左侧是「给什么」，右侧是「怎么发」**。窄容器（< 560px）时 gap 收窄、模型降级成图标；再窄则右侧组整体换行（`flex-wrap`），靠 `margin-left: auto` 换行后仍贴右。

### 6.0.1 谁是锚点、谁不是

插槽的语义是**命名锚点**（见 `docs/component-spec.md`「插槽机制」）：按名字匹配、可选、可被 `slotHasContent()` 消费。据此给 AgentInput 定边界：

```html
<!-- 使用者写的：只挂锚点内容，绝不写编辑器 -->
<ld-agent-input placeholder="描述你的任务">
  <button slot="toolbar-start">自定义</button>
  <div slot="notice">当前工作区只读</div>
</ld-agent-input>
```

| 区域                            | 是否锚点    | 理由                                                                                                                                  |
| ------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `toolbar-start` / `toolbar-end` | ✅ 公开锚点 | 使用方最常自定义的地方；`slotHasContent()` 决定是否留位                                                                               |
| `notice`                        | ✅ 公开锚点 | 提示条内容由业务决定                                                                                                                  |
| **编辑器根**                    | ❌ **绝不** | 归 Lexical 所有。`setRootElement()` 第一件事是 `textContent = ''`，而基类会把这个删除判定为「用户主动删除」并永久剔除（§6.2 第 5 条） |
| 附件 rail                       | ❌          | 由 `attachments` 属性驱动，纯数据渲染；给锚点会引出「谁负责上传」的歧义                                                               |
| 模型 / 模式选择器               | ❌          | 由 `models` / `modes` 属性驱动                                                                                                        |

**三条硬约束**（骨架已实测，见 §3.3）：

1. 编辑器根必须是**模板内**的元素，**不带 `slot` 属性**，**不绑 `style=`**（Lexical 会写内联样式，Lit 更新会覆盖）。
2. 使用者**不要**在宿主里自己创建编辑器 div。它会被 `__ldCaptureContent` 收进内容集合、被搬进默认插槽或留在最前面。
3. `render()` 只更新工具栏 / rail / 菜单这些外围；编辑器内容归 Lexical，`setRootElement` 只在挂载与卸载时各调一次。

### 6.1 子组件

```
ld-agent-input              宿主：卡片、scroll、rail、toolbar、popup 定位、Lexical 实例
├─ ld-trigger-menu          光标锚定的建议列表（@ / / / 模型共用）
├─ ld-attachment-item       附件 chip（文件卡 / 图片缩略图 / 进度 / 失败）
└─ 复用 ld-button ld-icon ld-tag ld-tooltip ld-message ld-select ld-dropdown

内部（不对外注册为标签，只是 Lexical 节点类）：
├─ ReferenceChipNode        @ 引用 chip（DecoratorNode，decorate() → null）
├─ CommandChipNode          / 命令 chip（同上，粘在首位）
└─ ImageChipNode            图片附件 chip（hover 弹预览）
```

**`ld-trigger-menu` 是唯一必须新增的公开通用件**，也是这次真正的技术难点：分组、骨架、`aria-activedescendant`、面包屑下钻、上下翻转、视口收敛。做好之后 @ 与 / 只是两份 roster，模型选择是第三份——**不要写成三个组件**。

**chip 节点不做成公开标签**。它们是 Lexical 的节点类，DOM 由 `createDOM()` 直接产出（加 `contenteditable="false"`、`data-composer-chip="<source>"`），样式走全局 CSS 的 `.ld-agent-input__chip--file` 这类类名。做成公开标签会带来「Lexical 在什么时候 destroy 它」这个无法回答的生命周期问题。

**关于模型选择器**：不要用 `ld-select`。DSH 的模型菜单是两级（根：模型单元格 + 思考单元格 → 下钻模型列表带搜索 → 下钻思考等级），`ld-select` 的 `ld-option` 承载不了。用 `ld-trigger-menu` 的 `drill` 能力实现。

**chip 上的交互三件套**（这是选 B 的唯一理由，必须做扎实）：

| 交互         | 实现要点                                                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| hover 弹预览 | chip 的 `mouseenter` → 用 `ld-tooltip` 的定位逻辑渲染浮层；浮层必须 `portal` 出去（卡片有 `overflow` 与 `transform`，会被裁/被包含块吃掉） |
| 点击打开     | chip 上的 `click` → 派发 `ld-reference-activate`；**双击序列的第一次点击也要立刻生效**（DSH 明确这么做），并抑制已有非折叠选区时的激活     |
| 右键菜单     | `contextmenu` → 派发 `ld-reference-context-menu`，host 用现有的 `ld-dropdown` 接                                                           |

**选区抑制规则**：chip 的 `contenteditable="false"` 会让浏览器在点击时把光标放到 chip 旁边。如果用户是「想选中 chip 附近的文字」，这个位移会造成困扰——DSH 的做法是 `isKeyboardSelectable()` 返回 `false` 让方向键跳过 chip，但鼠标点选仍走原生。这条要在 P1 验收里专门测。

### 6.2 与本库现状的冲突点（实现前必须处理）

1. ~~**`src/popup.ts` 不够用。**~~ **已完成（见 §3.4）**。原来 `positionPopup` 强制 `width = trigger.width`、只支持上下翻转、没有对齐与高度收敛。现已扩为 `matchWidth` / `align` / `constrainHeight` / `viewportPadding` / `anchorRect`，`ld-select` 的既有行为保持不变（21/21 通过）。
2. **`@layer` 基线**（见 §3.3）：不能用 `@container` / `:has()` / `field-sizing` / anchor positioning，窄容器降级用 `ResizeObserver`，菜单定位用升级后的 `popup.ts`。
3. **chip 的浮层必须 portal 到 body**。卡片带 `border-radius` 与 `transform`（滚动动画）时会成为 `fixed` 后代的包含块，写在卡片内的浮层会被裁或错位。这是 DSH README 里点名写死的约束。
4. **Lexical 与 `@layer` 的冲突**：Lexical 的 `createDOM()` 产出的元素和它自己注入的样式不在我们的层里。**不要让 Lexical 带任何样式**，chip 的所有视觉都由 `.ld-agent-input__chip*` 在 `@layer ld-components` 内定义；否则会变成「未分层 CSS 压过所有组件层」，与现有架构冲突。
5. **Lexical 与 Light DOM 的冲突**：`LdElement` 会搬运宿主内的子节点到 `<slot>`。contenteditable 的根必须是**我们模板里的元素**，绝不能是宿主本身，否则基类的投影逻辑会去搬 Lexical 正在管理的 DOM。**编辑器根放在模板内、且不带 `slot` 属性**。
6. **Lexical 与 `useDefineForClassFields: false`**：本库用装饰器字段 + 关闭 class fields，Lexical 的 `EditorState` 内部用自己的结构，二者不冲突；但**不要**把 Lexical 节点类也写成带 `@property` 装饰器的形式——它们是纯类。
7. **`live()` 铁律不再适用**：没有内部 `<textarea>` 了。但**反向的坑要防**：contenteditable 不能在每次 `render()` 时重建，Lexical 的 `setRootElement()` 只在挂载/卸载时调一次，`render()` 里只更新工具栏、rail、菜单这些外围。**编辑器内容是 Lexical 的领域，不是 lit 的**。
8. **深色模式**：token 里没有「chip 高亮」的现成语义，需要新增一对（浅色取 `--ld-brand-color-1` 级别，深色对应），并同时写入 `[data-ld-theme='dark']` 块。
9. **新 css 要加进 `src/styles/index.css` 的 `@import` 列表**，且整文件包在 `@layer ld-components` 里。
10. **`sideEffects` 与 `test-tree-shaking`**：`lexical` 必须被断言隔离在 `agent-input` 入口内（见 §7）。
11. **三个必须显式做的初始化**（骨架已验证，缺任一条都会静默失败）：
    - `root.setAttribute('contenteditable', 'true')` —— Lexical 不代劳（§3.3 ③）；
    - `registerPlainText(editor)` —— 否则所有输入被丢弃且无报错（§3.3 ①）；
    - `registerHistory(editor, ...)` —— 否则撤销失效（§3.3 ②）。

---

## 7. 分阶段实施

已定：粒度拆出 `ld-trigger-menu` + `ld-attachment-item`；范围 P0 + P1。

| 阶段   | 内容                                                                                                                                     | 验收                                                                                                                                     |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **P0** | Lexical 接入（vanilla：core + `plain-text` + `history`，见 §3.3）+ 卡片 + 自动增高（14 行封顶）+ 附件 rail + Send/Stop 同位 + 提交状态机 | 中文输入法下 Enter 一次提交一次；粘贴图片；空文本不可发；失败保留草稿；撤销可用；**打包产物里除 `agent-input` 外任何入口都不含 Lexical** |
| **P1** | `ld-trigger-menu` + `@`/`/` 触发 + `ReferenceChipNode`/`CommandChipNode` + chip 三件套（hover 预览 / 点击 / 右键）+ `references` 输出    | `@` 句中出现、`/` 只认首位；方向键环回且跳过 chip；Escape 不落值；Tab 下钻目录；**hover 图片 chip 弹预览且不被卡片裁切**                 |
| **P2** | 模型 + 思考等级 + 模式（两级菜单）                                                                                                       | 切换模型后思考等级回落默认；窄容器降级成图标；`caps` 缺失时有提示而非静默                                                                |
| **P3** | 队列/steer、引用（quote）、草稿持久化、上下文占用环                                                                                      | 忙碌 Enter 行为可切换且按钮文案一致                                                                                                      |

P0 与 P1 的边界就是「编辑器能力」与「chip 能力」。P0 结束时编辑器已经能打字、能换行、能撤销，只是还没有 chip——**这个顺序不能颠倒**，否则会在 chip 还没稳定时就开始调菜单，两件事的 bug 会互相掩盖。

**P0 里最容易被低估的两块，都不是界面**：

1. **提交状态机**。`submitting → sending → idle` 三态必须和「草稿何时清空」绑死。DSH 把清空放在 host 接受之后一次性完成，就是为了避免「消息已发出但输入框还留着」和「输入框清了但消息没发出去」这两种最伤信任的失败。
2. **打包边界**。Lexical 70 KB 一旦漏进主入口，这个库就不再是轻量库。`npm run test:tree-shaking` 的断言要加一条：**按需产物里，除 `agent-input` 外任何一个组件入口的产物不得出现 Lexical 特征串**。这条要在 P0 就落地，不能等。

---

## 8. 待决事项

已拍板：

- ✅ 文本基座 **B（Lexical contenteditable + 原子 chip）**，理由是 chip 必须能被 hover/click/右键。
- ✅ 粒度：拆出 `ld-trigger-menu` + `ld-attachment-item`。
- ✅ 范围：P0 + P1。

还需要你定：**无**（全部拍板完成）。

4. ✅ **Lexical 依赖形态：`dependencies`。** 决定理由：AgentInput 是重点能力，希望开箱即用，不让使用方还要记得装三个包并手动对齐版本。代价是本库的安装体积增加约 5.8 MB（源码，不影响产物大小——按需入口不 import 就不会进产物）；`lexical` / `@lexical/plain-text` / `@lexical/history` 三个包必须锁同一个小版本（0.x 跨小版本有 breaking）。

> `@lexical/history` 这条已由骨架验证给出答案：**必须装**（§3.3 ②）。原来的「先不装」建议不成立——撤销会完全失效，且是静默失效。

另外两个不阻塞但要知道的风险：

- **`src/popup.ts` 要先升级**（§6.2 第 1 条）。这是公共基建，改它会影响 select / dropdown / date-picker，建议单独一轮，不混在 AgentInput 里做。
- **chip 的浮层必须 portal**。卡片有 `border-radius` + `transform`（做滚动动画时），会成为 `fixed` 的包含块，直接写在卡片里的浮层会被裁或错位。DSH 的 README 里专门写了这条约束——他们的 composer 是 `position: fixed` 后代的 containing block，所有浮层必须 `portal` 到 body。
- **打包入口要单独跑一次体积断言**。实测 AgentInput 入口约 67 KB gzip 增量，占到整库现有体积的相当比例；如果使用方只想要一个对话框，不该为此付费。

---

## 9. 明确不做

- 不做富文本（加粗、列表、Markdown 预览）——那是编辑器的活，不是输入框的活。
- 不做消息渲染与流式输出。
- 不做上传：`<input type="file">` 只负责产生 `File[]`，其余交给 host。
- 不自带 toast/confirm 体系，复用 `ld-message`、`ld-dialog`。

---

## 10. 出处

调研中使用的一手来源（按本文引用顺序）：

- DSH — [`@deepseek-ai/dsh-client-ui-conversation` README](https://raw.githubusercontent.com/deepseek-ai/deepseek-harness/master/packages/client/ui-conversation/README.md)；以及本机安装产物中 `dsh-client-ui-conversation` / `-input-trigger` / `-model-selection` / `-attachment` / `-commands` / `-file-upload` 的打包代码（双坐标系、`arbitrate`、IME 宽限窗口、附件 rail、发送位状态均读自源码）。
- assistant-ui — [`ComposerInput.tsx`](https://github.com/assistant-ui/assistant-ui/blob/main/packages/react/src/primitives/composer/ComposerInput.tsx)、[`isCompositionKey.ts`](https://github.com/assistant-ui/assistant-ui/blob/main/packages/core/src/utils/isCompositionKey.ts)、[`detectTrigger.ts`](https://github.com/assistant-ui/assistant-ui/blob/main/packages/react/src/primitives/composer/trigger/detectTrigger.ts)、[Mentions 指南](https://www.assistant-ui.com/docs/guides/mentions)。
- Vercel AI Elements — [`prompt-input.tsx`](https://github.com/vercel/ai-elements/blob/main/packages/elements/src/prompt-input.tsx)。
- Ant Design X `Sender` — [`Sender` 文档](https://github.com/ant-design/x/blob/main/packages/x/components/sender/index.en-US.md)、[`TextArea.tsx`](https://github.com/ant-design/x/blob/main/packages/x/components/sender/components/TextArea.tsx)、[`SlotTextArea.tsx`](https://github.com/ant-design/x/blob/main/packages/x/components/sender/components/SlotTextArea.tsx)。
- LibreChat — [`useHandleKeyUp.ts`](https://github.com/danny-avila/LibreChat/blob/main/client/src/hooks/Input/useHandleKeyUp.ts)、[`useTextarea.ts`](https://github.com/danny-avila/LibreChat/blob/main/client/src/hooks/Input/useTextarea.ts)、[`ChatForm.tsx`](https://github.com/danny-avila/LibreChat/blob/main/client/src/components/Chat/Input/ChatForm.tsx)。
- Tiptap / Lexical — [`mention.ts`](https://github.com/ueberdosis/tiptap/blob/main/packages/extension-mention/src/mention.ts)、[`LexicalMenu.tsx`](https://github.com/facebook/lexical/blob/main/packages/lexical-react/src/shared/LexicalMenu.tsx)、[`LexicalTypeaheadMenuPlugin.tsx`](https://github.com/facebook/lexical/blob/main/packages/lexical-react/src/LexicalTypeaheadMenuPlugin.tsx)。
- 产品侧 — [VS Code Copilot 上下文](https://code.visualstudio.com/docs/chat/copilot-chat-context.md) / [Chat 视图](https://code.visualstudio.com/docs/agents/run/chat-view.md)；[Cursor prompting](https://cursor.com/docs/agent/prompting.md) / [agent overview](https://cursor.com/docs/agent/overview.md)；[Claude Code commands](https://code.claude.com/docs/en/commands.md) / [interactive mode](https://code.claude.com/docs/en/interactive-mode.md)；[Claude 模型与思考设置](https://support.claude.com/en/articles/8664678-change-the-model-effort-and-thinking-settings)；[ChatGPT release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes)；[WorkBuddy 文档](https://www.workbuddy.ai/docs/workbuddy/Create-Task)。

标注：WorkBuddy 的控件布局与 ChatGPT 的粘贴阈值有一部分仅见于第三方拆解，正文中已按一手/二手区分措辞；DSH 与开源库的结论均为源码或官方文档直接可查。
