# 桌面集成和上游贡献

## 选择接入方式

1. **原版可直接用的功能优先。** 使用公开的插件和脚本接口。提供安装、移除、兼容范围和一个可验证的例子。用户保留原版的工程、快捷键和效果控件。
2. **可独立运行的制作工具。** 在本仓库实现编译和模板逻辑。向原版交付效果时，明确说明插件依赖。含有原生节点实例的 `.bae` 工程目前仍需桌面集成版，原版兼容性按具体插件验证。
3. **宿主缺少能力时。** 在桌面集成分支集中维护必要的注册、命令和 GPU 调度。通用接口从上游 `dev` 单独开分支，先给出原版能复现的场景和回归测试。保留原有行为和依赖边界，单独讨论上游是否接受扩展点。

## 单独验证节点图

本仓库的 Rust 库 `bae-graph-core` 只依赖 Serde 和 serde_json。无需启动桌面应用或创建 GPU 设备。

```sh
cargo test --locked
cargo run --locked --example check -- assets/node-graphs/time-mix.baegraph assets/node-graphs/wave.baegraph
```

- [端口定义](src/ports.rs)规定每种运算可连接的输入与输出。
- [编译器](src/lib.rs)校验 `.baegraph`，按依赖排序，同时识别时间变化和跨区域采样。
- [WGSL 生成器](src/wgsl.rs)为桌面渲染器生成函数和常量表。简单渐变和反相走固定着色器。生成的函数需要宿主提供采样和颜色转换接口。

## 和上游协作

独立仓库维护节点语义、编译和模板。桌面分支负责原生面板、命令、关键帧和渲染。核心升级时在桌面分支固定新的完整提交号，更新锁文件，验证示例和渲染结果。品牌、打包与功能改动分开提交。

通用问题从上游 `dev` 单独开分支，附最小复现和回归测试。增强版的节点依赖和品牌变更留在集成分支。网页工具通过浏览器 WebMCP 接入。独立 MCP 服务仍在规划中。

## 第一组可复现的开发版本

| 内容 | 提交 |
|---|---|
| 上游代码基线 | [5cc5ea095](https://github.com/FELIXDAD/BetterEffects/commit/5cc5ea0957195e0a6f62101a40ac372391ac9a33) |
| 图像节点核心 | [a06691876](https://github.com/Yukk1o/BAE-Enhanced/commit/a06691876725e70dfc993520e511292abc2987f9) |
| 原生图像节点，含许可声明 | [452e1d2ff](https://github.com/Yukk1o/betterAfterEffects/commit/452e1d2ff87a37f9288936b2cedeac30914338a7) |
| 桌面集成，含品牌和打包 | [9d21c6340](https://github.com/Yukk1o/betterAfterEffects/commit/9d21c634027f950d820dd6e7d299676cc75f0e41) |

桌面分支前四个提交依次引入核心与命令、动态着色器支持、图像效果和原生面板。后两个提交负责品牌、文件关联和打包。准备对上游贡献时按独立需求选取，移植节点核心前与维护者确认依赖方式。

从桌面仓库目录重建这组版本并验证节点功能。第一次构建要联网获取锁定依赖。

```sh
git switch --detach 9d21c634027f950d820dd6e7d299676cc75f0e41
cargo build --locked -p bae -p bae-aex-runner
cargo test --locked -p bae-effects --test stack image_graph -- --test-threads=1
cargo test --locked -p bae-motion -p bae-ui-motion -p bae-shell --lib node_graph -- --test-threads=1
```

更新核心时，先在本仓库验证模板和编译结果，再将公开提交的完整哈希填入桌面 `crates/bae-model/Cargo.toml` 的 `bae-graph-core.rev`，同步 `Cargo.lock`。本地绝对路径不进入提交。

## GPU 实时预览

### 图层输入与合成时间

[桌面分支 eb9b66ece](https://github.com/Yukk1o/betterAfterEffects/commit/eb9b66ece01261b49346c095b5c87f331834acd4) 锁定[核心 aac059c](https://github.com/Yukk1o/BAE-Enhanced/commit/aac059c4496e144dfbb07616fa68f45fa85d379b)。[图层预览](docs/desktop.md#图层预览)在工作线程按效果路径读取前序结果，分支和最终输出共享 GPU 输入。只有依赖图像的分支才需要取图。预览跟随图层时间、合成帧率及实例中公开的渐变参数。

定向回归覆盖蒙版、同一图层的多个效果、调整图层、预合成、关键帧与时间拉伸、透明边缘、线性颜色和纹理有效区域。在 320 × 160 测试图上，完整、半分辨率和四分之一分辨率均能取得正确的前序画面。在同一帧连续调节 24 次 WGSL 默认值，输入帧版本和两条管线均保持不变。

```sh
cargo test --locked -p bae-ui-motion --lib -- node_graph live_preview_prepares_ahead_of_the_first_drag --test-threads=1
```

### 示例输入与插件对照

[桌面分支 e301fa935](https://github.com/Yukk1o/betterAfterEffects/commit/e301fa935bc289223513cfe0f95380b08c0302b2) 锁定[核心 f7e3aa0](https://github.com/Yukk1o/BAE-Enhanced/commit/f7e3aa09f9dcce097881c300bd597be1f1263dad)。从「窗口 → 节点图」选择「脉冲光环」，右键 `amount` 查看灰度遮罩。此时「颜色输出」节点仍应显示彩色结果。用法和预览范围见[实时预览](WEB.md#实时预览)。

从网页导出「脉冲光环」和「棱镜旋钮」两个插件，在带有效果控件右键菜单、不含节点编辑器的 Windows BAE 0.2.5 本地构建中安装。以 30 fps 分别对比第 15 帧的 960 × 540、第 0 帧的 480 × 270 和第 30 帧的 240 × 135。以下结果来自 8 位 RGBA 输出。

| 对比 | 工程 | 组数 | RGB 最大绝对差 | Alpha 最大绝对差 |
|---|---|---|---|---|
| 增强版图层效果与插件 | 默认、32 bpc 线性 sRGB | 12 | 1 | 0 |
| WebGPU 最终预览与插件 | 默认 | 6 | 1 | 0 |

这组测试的两个示例均为生成器。该版本的滤镜输入为内置测试图。

### 合成摄影机和世界坐标投影

[桌面集成 8ebf20c4a](https://github.com/Yukk1o/betterAfterEffects/commit/8ebf20c4afb8d62e4cf5092ca52670dea8f584d5) 使用[节点核心 eea185679](https://github.com/Yukk1o/BAE-Enhanced/commit/eea1856799097c8980c23695b8d8e6ef36e08f2c)。两个[摄影机工程](docs/camera.md)均为 960 × 540、24 fps，在 Windows 的 RTX 4070 Laptop GPU 上使用 D3D12。运行[摄影机测试脚本](tests/compare_camera_node.py)可生成工程并自动检查以下结果。

| 场景 | 测量结果 |
|---|---|
| 标记投影，按原尺寸、1/2 和 1/4 共取 8 帧 | 与独立针孔模型相比，中心偏差不超过 0.31 个输出像素 |
| 「投影点」和 WGSL 直接乘矩阵 | 同样 8 帧的 8 位 RGBA 逐像素一致 |
| 透视网格 | 第 0、36、72、108 帧均在预期位置检出地面圆环 |
| 两台摄影机切换、反向跳帧和调整出点 | 标记偏差小于 0.19 像素，无活动摄影机时恢复默认视角 |
| 200% 时间伸缩的二维预合成 | 8 次内外层画面对照均一致，包含调整外层焦距后的同帧重绘 |

桌面效果和节点预览都从已求值的合成读取镜头。只有使用摄影机的着色器才接收相关常量。普通节点图的缓存键不依赖摄影机。单独选中摄影机节点也能查看读数。原版声明式插件暂时没有实时镜头数据，静态矩阵运算仍可导出。

## 兼容性记录

- [WGSL 控件](docs/controls.md)使用「棱镜旋钮」和「脉冲光环」测试七种控件。增强版原生效果通过 MCP 返回属性名，另一个不含节点编辑器、带效果控件右键菜单的 Windows BAE 0.2.5 本地构建用同一批属性名驱动导出的插件。[对照脚本](tests/compare_controls.py)在固定时间逐项改值，设置关键帧和表达式，再将工程保存重开，以 960 × 540、480 × 270 和 240 × 135 取样。26 组 8 位 RGBA 对照中 22 组完全一致，另 4 组 RGB 最大绝对差为 1，Alpha 全部一致。

- [摄影机示例](docs/camera.md)在 Windows BAE 0.2.5 本地构建上分别保存、重开原生工程和插件工程。插件宿主包含效果控件右键菜单改动，不含节点编辑器。在 960 × 640、24 fps 的第 0、48、96、144 帧，光环中心和大小均随摄影机变化。8 位输出的 RGB 最大绝对差为 1，Alpha 完全一致。复现方法见[工程生成脚本](tests/compare_camera.py)。

- 在不含节点编辑器的 Windows BAE 0.2.5 本地构建上安装 9 个自动生成的插件。构建含效果控件右键菜单改动。对照桌面集成版测试默认工程和 32 bpc 线性 sRGB 工程，30 fps 下取第 15 帧全分辨率、第 0 帧半分辨率和第 30 帧四分之一分辨率。54 组 8 位 RGBA 预览中 40 组完全一致，光波、UV 映射和波浪扭曲部分像素的 RGB 最大差值为 1，Alpha 一致。预览不代表浮点缓冲逐位相同。
- 在上述构建中逐项调整可调渐变的 5 个参数和时间混色的 3 个参数，均改变输出。用自动生成的时间混色 0.2.0 渲染原手写版示例工程，前 31 帧与原插件输出一致。
- 在 Windows 上使用不含节点编辑器的 BAE 0.2.5 本地构建验证了 `plugins/time-mix` 的检查、打包、安装与渲染。这个构建另含效果控件右键菜单改动。速度为 1、30 fps 时，第 15 帧与桌面集成版节点图的 960 × 540 RGBA 输出一致。
- 渐变、时间混色和波浪扭曲的第 15 帧与提取核心前的输出逐像素一致。此检查针对开发版本，未涵盖所有平台和所有节点组合。
- 对上游 `dev` 的 `202ae04276b3ecad2a275c6d63e85094b504a164` 预演 Git 合并，节点提交和完整桌面分支均没有文本冲突。未构建合并后的版本。更新上游后需重新检查菜单顺序、命令注册和渲染结果。

### 复测插件渲染

[双宿主测试](tests/compare_hosts.py)需要 Python、Pillow 和两个支持标准输入输出 MCP 的 BAE 构建。脚本为两个宿主分别创建临时 `BAE_HOME`，自动导出、安装、应用和渲染示例。每组要求 RGB 各通道最大差值不超过 1，Alpha 完全一致。将下面的程序路径替换为本机构建路径。

```sh
python tests/compare_hosts.py --compiler target/release/bae-graph --bae /path/to/bae --enhanced /path/to/enhanced/bae
```
