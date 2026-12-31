# 桌面节点编辑器

[下载 Windows x64 增强版](https://github.com/Yukk1o/betterAfterEffects/releases/tag/enhanced-v0.2.11-r1)（社区版，非官方）。将压缩包完整解压到新目录，双击「打开日蚀扫描波.cmd」。选中 Pulse 图层，拖动时间线，再从「窗口 → 节点图」点击「从图层载入」。

## 从旧版升级

- 运行 `bae-enhanced.exe` 会加载插件。示例启动脚本使用安全模式。含原生节点的工程请用增强版打开，向原版用户分享效果时可[导出插件](plugins.md)。
- 增强版默认与原版分开保存设置和缓存，沿用旧版启动脚本创建的配置。若手动设置过 `BAE_HOME`，请为两版指定不同目录。
- 后续版本请从「帮助 → 增强版发布页」下载。程序不会自动安装原版更新。

## 构建与启动

按[桌面集成分支](https://github.com/Yukk1o/betterAfterEffects/tree/integration/native-node-graph-0.2.11)的开发说明准备构建环境。Cargo 会获取该分支锁定的节点核心。

```sh
git clone --branch integration/native-node-graph-0.2.11 --single-branch https://github.com/Yukk1o/betterAfterEffects.git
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

## 跟随摄影机

将「摄影机追踪标记」或「摄影机透视网格」模板添加到铺满合成的二维图层。在图层输入模式选中「合成摄影机」，检查当前视角和镜头读数。摄影机使用合成时间，效果参数使用图层时间。参见[示例工程、世界坐标投影和矩阵端口](camera.md)。

## 独立预览

「示例输入」使用 960 × 540 测试图，时间范围为 0 到 10 秒，帧率为 30 fps。可以在没有合成时编辑节点，也可以右键输出端口检查单条分支。[网页编辑器](../WEB.md#实时预览)使用相同的测试图。

[属性节点设计与实机示例](property-graph.md) · [平面锚点面板](planar-anchor.md) · [返回首页](../README.md) · [构建基线和兼容性](../INTEGRATION.md)
