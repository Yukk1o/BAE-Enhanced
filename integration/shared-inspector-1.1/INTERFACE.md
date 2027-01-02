# BAE 共用侧栏 1.1.0 接入接口

在离线包中放入同版 `bae-inspector.js`、`bae-inspector.css` 和 Apache-2.0 `LICENSE`。先加载本地样式，再以经典脚本在调用方之前载入 JS。入口仍为 `globalThis.BaeInspectorV1`。增强网页直接引用这对文件。原版正式 API 1.2 与交换 API 1.1 将相同原字节放入各自的 `panel/`，更新现有许可及摘要清单，沿用各自权限与桥接。

## 参数行

`field({key,label,state,lang,mark,detail,source,controls,text,onDisconnect})` 接收真实参数键。四种状态为 `editable`、`linked`、`waiting`、`readonly`。连线使用 `source: {node, port, label?}`，仅在授权可断时提供 `onDisconnect`，宿主以当前文档、修订、选择和实际端口复核后提交。编辑态传 `controls: Node[]`。类型详情按需展开。

`number({value,label,unit,onPreview,onCommit,onCancel})` 仍返回 `{element,input,show}`。Enter 或显式合成的擦动 `change` 确认，`onCommit(next, {reason,text})` 的 `next` 是有限 JS 数值。宿主同步返回 `false` 拒绝，或用 `show` 同步读回值。空、无效及同值无提交。已有草稿遇到 Esc、失焦、无效、同值或拒绝时，`onCancel({reason,value})` 通知还原。数值、范围、舍入及撤销由原宿主处理。

原标量控件直接放入 `controls`。原向量保持每轴一个 `label.bai-axis`，含轴名文字或 `span` 及一个 `number.element`。共件把轴名置于数值上方，让第一轴和标量从同一列起。轴组按可用宽度折行，滑杆让位，单位保留在输入外。去掉适配层会给 `.bai-axis` 或其行强制通栏的规则。

## 抽屉与预览

```js
const drawer = globalThis.BaeInspectorV1.bindDrawer({
  root, canvas, drawer: side, preview: monitor, inspector: properties,
  previewButton: previewTab, paramsButton: paramsTab,
  defaultPane: "params",
  previewContent: actualImage,
  narrowControls: {
    tabs: tabRow,
    collapseButton: collapseTab,
    wideFoldButton: wideFold,
    onNarrowPreview(active) {
      // 记录宽窗折叠偏好。窄窗预览开启时同步展开实际画面区。
      syncMonitorBody(!active && wideFolded);
    },
  },
  onPreviewVisibility({visible, pane, collapsed, narrow, reason}) {
    // 仅在 visible 改变时处理资源。隐藏作废本地任务和原生回执。
    // 显示时按当前图、端口或已重新核验的宿主源取帧。
    syncPreviewVisibility(visible);
  },
});
```

- `narrowControls` 可选。启用时，`tabs` 是抽屉的直属子元素，包含预览、参数和收合三个原生按钮。每个页签挂自身内容区的 `aria-controls`。无需给三个按钮另挂切页、关闭或重开监听。两内容区也是抽屉的直属子元素。共件负责窄窗状态与焦点，`wideFoldButton` 仅在窄窗隐藏。
- 窄窗页签选择并开启目标内容。收合将焦点交回当前页签，留下页签条并隐藏两个内容区。初始焦点留在宿主调用点。宽窄变化会尽量将原焦点移至当前可用的页签或宽窗折叠按钮。工具栏整栏开关继续使用 `setCollapsed(boolean)`，可以由 `state().collapsed` 判断点击时该开还是该收。它也覆盖紧凑收合状态。若宿主重建自己的工具栏，沿用既有键盘焦点策略。
- `onNarrowPreview(active)` 同步发生在 `onPreviewVisibility` 之前。使用布尔值切换实际预览体的展开状态，宽窗折叠偏好由宿主储存。此钩子同步调整 DOM，无需在内部回调 `drawer.refresh`，也不应启动取帧。显示宽窗时可复用原折叠处理并调用 `refresh("host")`。
- `show("preview" | "params")` 切页并退出紧凑收合。整栏隐藏由 `setCollapsed(false)` 另行打开。`state()` 返回 `{visible,pane,collapsed,narrow}`。可见性考虑文档、整栏或紧凑收合、画面区非零盒和 CSS visibility。布局之外的宿主状态改变后调用 `refresh("host")`。`reason` 包括 `pane`、`collapse`、`reopen`、`width`、`document`、`size`、`host`，用作提示。释放时 `dispose()`。
- 原版沿用 `#drawerTabs`、`#drawerPreview`、`#drawerParams`、`#closeDrawer`、`#foldPreview` 和实际画面 `#image`。撤掉 `#drawerTabs` 原有在窄窗强设 `display:flex` 和折行高度的布局声明，其余宿主视觉规则可保留。把宽窗原 `foldMonitor` 的 DOM 更新与 `refresh` 分开，适配钩子只调 DOM 部分。宿主监看、画面释放、切层或切工程后的源校验，继续走原版路径。窄窗可按真实可用高度调整宿主画面尺寸。

来源为 BAE-Enhanced，版本、源提交及 SHA-256 见 `sources.json`。回退同时恢复旧的共件字节、调用参数、宿主监听与 CSS，参见 `README.md`。
