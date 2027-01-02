# 两端共用侧栏接口 1.0.0

将同版 `bae-inspector.js` 和 `bae-inspector.css` 放入各自离线包。原版 0.1.17 先加载本地样式和普通 `<script src="./bae-inspector.js"></script>`，再加载调用它的 UI 脚本。增强网页也加载这两份原件。公开入口为 `globalThis.BaeInspectorV1`。无网络、宿主、模块加载器或跨仓目录依赖。

## 参数行

```js
const ui = globalThis.BaeInspectorV1;
const row = ui.field({
  key: "factor", label: "混合系数", state: "linked", lang: "zh",
  source: { node: "split_vec2", port: "x" },
  detail: "系数 · Float",
  onDisconnect({ key, source }) {
    // 调用端再核当前文档、目标及原线，使用现有的撤销事务。
  },
});
properties.replaceChildren(row);
```

- `state` 为 `editable`、`linked`、`waiting` 或 `readonly`。可编辑态接收调用端创建的 `controls: Node[]`，只读或等待态可给 `text`。已连态接收精确的 `source.node`、`source.port`，可另给 `source.label`。没有 `onDisconnect` 时不显示断开按钮。
- 有 `detail` 时名称支持点开详情。已有类型标记可通过 `mark: Node` 提供。一个真实参数只调用一次，端口键和源字段按原样传入。函数返回独立 DOM 行，无写图副作用。
- `number({value,label,unit,onPreview,onCommit,onCancel})` 返回 `{element,input,show}`。把 `element` 放进参数行。调用 `show(value)` 可同步滑块的临时显示。输入时 `onPreview(number)`。Enter 或手势适配器的显式合成 `change` 才能确认。传给 `onCommit(next, {reason,text})` 的首参是有限 JS `number`，`reason` 为 `enter` 或 `scrub`，`text` 是控件当前字符串。空值、非数字和同值无提交。宿主同步返回 `false` 或在提交回调中调用 `show(oldValue)` 均可拒绝。宿主成功写入或发生外部更新后应按当前值重新渲染行。
- Esc、失焦、空或非法文本确认、等值编辑、宿主拒绝均按需要还原原显示。已有草稿时通知 `onCancel({reason,value})`，原因分别为 `escape`、`blur`、`invalid`、`unchanged`、`rejected`。宿主清理临时预览和滑杆，不生成撤销。文本值通过宿主原范围和数据类型校验，超限不夹值。

## 窄窗抽屉

```js
const drawerState = ui.bindDrawer({
  root, canvas, drawer, preview, inspector, previewButton, paramsButton,
  defaultPane: "params",
  previewContent: monitorBody,
  onPreviewVisibility({ visible, pane, collapsed, narrow, reason }) {
    // visible 为 false 时停播并作废在途帧，恢复时按当前来源请求。
  },
});
drawerState.show("params");
```

`root` 是容纳画布和侧栏的排版父元素，`canvas` 是画布所在可伸缩区域。`drawer` 包含预览、属性及其切换按钮。639px 以下切页实际隐藏另一个内容区，宽窗仍按宿主停靠显示。`previewContent` 默认为 `preview`，可传入随自身折叠隐藏的画面区。控件设置入口由参数标题区承载。

`show("preview" | "params")` 切页，`setCollapsed(true | false)` 收合或重开抽屉并返回当前状态。调用 `state()` 可随时获取 `{visible,pane,collapsed,narrow}`。`visible` 同时考虑实际预览区域尺寸、CSS 隐藏、抽屉收合和文档可见性。`onPreviewVisibility` 初始化时及状态变化时通知，覆盖切页、收合、重开、宿主隐藏及宽窄变化。若宿主通过额外状态调整预览，调整后调用 `refresh("host")`。`reason` 是变化来源提示，宿主以 `visible` 加当前来源来停播、使已排帧失效并恢复取帧。退出时 `dispose()`。

原版正式及交换均使用这两份原字节。Apache-2.0，出处和摘要以 392 的 sources.json 及 LICENSE 为准。原版的桥接、镜头解绑、模式防护和撤销向各自宿主保留。
