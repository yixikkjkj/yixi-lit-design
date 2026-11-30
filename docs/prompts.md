# 一些修改

从组件示例的页面中，我看到一些需要修改的地方：

button组件的虚线按钮，按下的时候没有反馈，我希望变成按下填充的样式
不需要分割线、卡片组件，场景太少了
多选框在选中和没有选中时，有高度不一致的情况
日期选择器样例太少了，没有日期区间的选择
全局提示的成功提示没有icon

# 一些修改

我发现ld-tabs的内容，显示在ld-tab的上面，这不对，应该显示在ld-tab的下方。

然后我需要对demo页面进行改版，扩展一下当前的示例：

- 布局分为左右两侧，左边是组件的名称，右侧是具体组件的demo
- 具体组件的demo，需要有展示、代码、输入参数和格式表格这些内容

接着我发现当我更新docs文档时，dev命令也会hot reload，看起来是不必要的，需要检查一下配置项

# 一些疑问

1. 我对 Lexical 还不了解，它是什么，实现了哪些功能，如何实现的？
2. 我其实对 lit 中的 slot 也不了解，我之前以为是直接通过custom elements就可以直接通过模板字符串到html的呢，这个slot做了什么？为什么会导致Lexical 与 Light DOM 的冲突，形象一点和我说吧。
3. Lexical 的使用真有不少的注意事项，我在想它是不是会限制我们的实现过程，使得本项目使用它一点都不丝滑，逐渐成为累赘。

## 答疑讨论

我对slot的顺序还是不太明白。我使用的模板字符串，不是一开始就会被lit拿去render成html么，它应该一开始渲染好就长成这个样子：

```html
<ld-agent-input>
  <div class="ld-agent-input__card">…</div>
  ← Lit 渲染的 <span slot="footer">我自己写的内容</span> ← 用户写的
</ld-agent-input>
```

而不是等到slot去搬运它吧。为什么shadow dom做了slot的事情，而light dom就不做了。这岂不是意味着，我使用的lit-html，可能只使用了其中一小部分功能？

## 答疑讨论

那么如果我的初始html中没有custom element，所有节点都是lit-html渲染的，那么slot也就完全没有用武之地了吧。

比如:

```html
<html>
  <head></head>
  <body id="app"></body>
</html>
```

这样一个html字符串，然后lit-html只在id=app的body下渲染，无论是append还是replace，好像都用不上slot

## 答疑讨论

我逐渐理解了你的意思。不过你说「但你也就用不到 ld-dialog、ld-tabs 这些组件了 —— 因为它们的功能依赖“用户内容能被投影进模板”」这句话，仿佛认为用户一定要在 ld-dialog 里面写点 `<span slot="someAnchor"></span>` 这样的代码一样。

我得到的另一个启示是：slot在LdElement这样写之后，其实变成了一个可以被用户自定义挂的锚点，是这样吗？

## 答疑讨论

可以把 插槽 = 命名锚点 + 可选 + 可被 slotHasContent 消费 这个记录下来。

所以我们的agentinput，应该是差不多这个样子：

```html
<ld-agent-input>
  <div slot="toolbar-start"></div>
  <div id="lexicalRoot"></div>
  <div slot="toolbar-end"></div>
</ld-agent-input>
```

这样的形态是我们所想要的吗？
