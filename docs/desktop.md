# 桌面节点编辑器

[桌面集成分支](https://github.com/Yukk1o/betterAfterEffects/tree/feat/native-node-graph)在 BAE 内提供原生节点面板。带有原生节点实例的工程需要用桌面增强版打开。向原版用户分享单个效果时，请[导出插件](plugins.md)。

## 构建与启动

按桌面仓库的开发说明准备构建环境，再执行以下命令。Cargo 会从本仓库获取桌面分支锁定的节点核心。

```sh
git clone --branch feat/native-node-graph --single-branch https://github.com/Yukk1o/betterAfterEffects.git
cd betterAfterEffects
cargo build --locked -p bae -p bae-aex-runner
cargo run --locked -p bae -- --safe-mode
```

## 图层预览

新建合成并选中一个纯色层，打开「窗口 → 节点图」。从[节点模板](../assets/node-graphs)里加载[光波](../assets/node-graphs/ripples.baegraph)，添加到图层。再把[波浪扭曲](../assets/node-graphs/wave.baegraph)作为第二个效果添加到同一层，播放时间线查看扭曲结果。波浪扭曲会采样它前面的图像。

1. **对照输入和输出**。在「效果控件」中选中第二个图像节点效果，点击节点面板的「从图层载入」。右键图像输入节点的输出端口，可看到经过蒙版和第一个效果处理的画面。再次右键同一端口查看扭曲结果。后续效果在合成窗口查看。
2. **比较不同位置**。预览区的「图层输入」可切换到指定图像节点效果之前或「蒙版与所有效果之后」。切换输入只影响预览。新图可先用图层末尾的画面试调，再点「添加到图层」。切换到「示例输入」可独立播放。
3. **检查动画**。图层模式下，拖动时间条和播放都会控制合成。公开的渐变参数和 WGSL 输入会按图层时间读取关键帧和表达式。试试[给 WGSL 节点做动画](controls.md)，也可以[用 3D 摄影机驱动光环和水面倒影](camera.md)。

图层预览使用图层原始宽高。调整图层使用合成尺寸，输入为下方图层合成的画面。预览分辨率只影响采样密度。选择其他图层、移除目标效果或切换工程后，面板会解除绑定，清除之前的图层画面。

## 独立预览

「示例输入」使用 960 × 540 测试图，时间范围为 0 到 10 秒，帧率为 30 fps。可以在没有合成时编辑节点，也可以右键输出端口检查单条分支。[网页编辑器](../WEB.md#实时预览)使用相同的测试图。

[返回首页](../README.md) · [构建基线和兼容性](../INTEGRATION.md)
