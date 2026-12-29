# BAE增强版

**BAE增强版是面向 [BetterEffects（BAE）](https://github.com/FELIXDAD/BetterEffects) 的开源增强工具集。** 你可以继续使用原版，按需安装单个效果。制作效果时，可以单独使用图像节点编译器，或用桌面集成版在原生面板里编辑节点图。

| 想做什么 | 从哪里开始 | 当前支持 |
|---|---|---|
| 在原版里用效果 | [时间混色插件](plugins/time-mix) | 安装后可调冷色、暖色和速度，使用原有效果控件 |
| 创建和检查节点图 | [节点核心](src/lib.rs) · [8 个示例](assets/node-graphs) | `.baegraph` 校验、类型检查、排序和桌面 WGSL 生成 |
| 在 BAE 窗口内连线和预览 | [桌面集成分支](https://github.com/Yukk1o/betterAfterEffects/tree/feat/native-node-graph) | 编辑、撤销、逐层保存、公开渐变参数和关键帧 |

## 在原版试用时间混色

下载或克隆本仓库。在仓库根目录执行以下命令，`bae` 指你安装的 BAE 可执行文件。无需编译桌面集成版或安装 Rust。

```sh
bae plugin check plugins/time-mix
bae plugin pack plugins/time-mix -o TimeMix.baeplugin
bae plugin install TimeMix.baeplugin
```

重新打开 BAE，选中纯色层，在效果列表里搜索「时间混色」或 `Time Mix`。把速度设为 `0`，画面停在冷色。调到 `1` 并播放时间线，画面在冷暖两色之间往返。将工程交给其他人时，也请提供相同的插件包。需要移除时可运行 `bae plugin remove io.github.yukk1o.time-mix`，使用该效果的工程仍需要它才能正常渲染。

这个示例是根据[时间混色节点图](assets/node-graphs/time-mix.baegraph)手工编写的原版插件。节点图自动导出仍在开发计划中。原版安装此插件后可以使用该效果，编辑完整连线目前需要桌面集成版。

## 在桌面集成版中编辑节点图

按桌面仓库的开发说明准备构建环境，再执行以下命令。Cargo 会从本仓库获取桌面分支锁定的节点核心。

```sh
git clone --branch feat/native-node-graph --single-branch https://github.com/Yukk1o/betterAfterEffects.git
cd betterAfterEffects
cargo build --locked -p bae -p bae-aex-runner
cargo run --locked -p bae -- --safe-mode
```

新建合成并选中一个纯色层，打开「窗口 → 节点图」。在面板中加载[光波](assets/node-graphs/ripples.baegraph)，添加到图层。再把[波浪扭曲](assets/node-graphs/wave.baegraph)作为第二个效果添加到同一层，播放时间线查看扭曲结果。波浪扭曲会采样它前面的图像。

## 单独验证节点图

本仓库的 Rust 库 `bae-graph-core` 只依赖 Serde 和 serde_json。无需启动桌面应用或创建 GPU 设备。

```sh
cargo test --locked
cargo run --locked --example check -- assets/node-graphs/time-mix.baegraph assets/node-graphs/wave.baegraph
```

- [端口定义](src/ports.rs)规定每种运算可连接的输入与输出。
- [编译器](src/lib.rs)校验 `.baegraph`，按依赖排序，同时识别时间变化和跨区域采样。
- [WGSL 生成器](src/wgsl.rs)为桌面渲染器生成函数和常量表。简单渐变和反相走固定着色器。生成的函数需要宿主提供采样和颜色转换接口。

## 与上游协作

新增功能优先走原版现有的插件、命令和脚本接口。需要原生界面或渲染器配合时，在 fork 上验证。可独立使用的通用接口优先向上游提议，上游采纳后移除本地重复实现。详见[构建基线与贡献边界](INTEGRATION.md)。

独立仓库维护节点语义、编译和模板。桌面分支负责原生面板、命令、关键帧和渲染。核心升级时在桌面分支固定新的完整提交号，更新锁文件，验证示例和渲染结果。品牌、打包与功能改动分开提交。

通用问题从上游 `dev` 单独开分支，附最小复现和回归测试。增强版的节点依赖和品牌变更留在集成分支。独立 MCP 制作工具和网页编辑器仍在规划中。

## 许可

本项目采用 [Apache-2.0](LICENSE)。部分节点签名、编译逻辑和示例改编自 [Kilonova](https://github.com/MAD-Producer/Kilonova)，保留其 [MIT 声明](assets/licenses/Kilonova.txt)。
