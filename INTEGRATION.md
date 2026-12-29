# 桌面集成和上游贡献

## 选择接入方式

1. **原版可直接用的功能优先。** 使用公开的插件和脚本接口。提供安装、移除、兼容范围和一个可验证的例子。用户保留原版的工程、快捷键和效果控件。
2. **可独立运行的制作工具。** 在本仓库实现编译和模板逻辑。向原版交付效果时，明确说明插件依赖。含有原生节点实例的 `.bae` 工程目前仍需桌面集成版，原版兼容性按具体插件验证。
3. **宿主缺少能力时。** 在桌面集成分支集中维护必要的注册、命令和 GPU 调度。通用接口从上游 `dev` 单独开分支，先给出原版能复现的场景和回归测试。保留原有行为和依赖边界，单独讨论上游是否接受扩展点。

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

[桌面分支 e301fa935](https://github.com/Yukk1o/betterAfterEffects/commit/e301fa935bc289223513cfe0f95380b08c0302b2) 锁定[核心 f7e3aa0](https://github.com/Yukk1o/BAE-Enhanced/commit/f7e3aa09f9dcce097881c300bd597be1f1263dad)。从「窗口 → 节点图」选择「脉冲光环」，右键 `amount` 查看灰度遮罩。此时「颜色输出」节点仍应显示彩色结果。用法和预览范围见[实时预览](WEB.md#实时预览)。

从网页导出「脉冲光环」和「棱镜旋钮」两个插件，在带有效果控件右键菜单、不含节点编辑器的 Windows BAE 0.2.5 本地构建中安装。以 30 fps 分别对比第 15 帧的 960 × 540、第 0 帧的 480 × 270 和第 30 帧的 240 × 135。以下结果来自 8 位 RGBA 输出。

| 对比 | 工程 | 组数 | RGB 最大绝对差 | Alpha 最大绝对差 |
|---|---|---|---|---|
| 增强版图层效果与插件 | 默认、32 bpc 线性 sRGB | 12 | 1 | 0 |
| WebGPU 最终预览与插件 | 默认 | 6 | 1 | 0 |

两个示例均为生成器。依赖图层输入的滤镜在编辑器中使用内置测试图，实际素材、前序效果和关键帧需在合成窗口检查。

## 兼容性记录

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
