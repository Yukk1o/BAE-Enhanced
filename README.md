# BAE增强版

**BAE增强版是面向 [BetterEffects（BAE）](https://github.com/FELIXDAD/BetterEffects) 的开源增强工具集。** 你可以继续使用原版，按需安装单个效果。制作效果时，可以单独使用图像节点编译器，或用桌面集成版在原生面板里编辑节点图。

| 想做什么 | 从哪里开始 | 当前支持 |
|---|---|---|
| 在线制作效果 | [打开网页版](https://yukk1o.github.io/BAE-Enhanced/) · [WGSL 示例](https://yukk1o.github.io/BAE-Enhanced/?template=aurora) | 点阵画布、WebGPU 预览、WebMCP 工具、浏览器导出插件 |
| 在原版里用效果 | [时间混色插件](plugins/time-mix) | 安装后可调冷色、暖色和速度，使用原有效果控件 |
| 把节点图做成原版插件 | [导出器](src/plugin.rs) · [命令行](src/bin/bae-graph.rs) | 生成插件源码或 `.baeplugin`，支持公开参数、时间变化和跨像素采样 |
| 创建和检查节点图 | [节点核心](src/lib.rs) · [8 个示例](assets/node-graphs) | `.baegraph` 校验、类型检查、排序和桌面 WGSL 生成 |
| 在 BAE 窗口内连线和预览 | [桌面集成分支](https://github.com/Yukk1o/betterAfterEffects/tree/feat/native-node-graph) | 原生 GPU 分支预览、编辑、撤销、逐层保存、公开渐变参数和关键帧 |

## 网页编辑器与 WebMCP

打开[极光示例](https://yukk1o.github.io/BAE-Enhanced/?template=aurora)，选中 WGSL 滤镜，修改 `time` 前的倍率或混合颜色，按 Ctrl + Enter 应用，再点击播放和「导出插件」。也可以从左上角切换示例，单击两个端口建立连线，右键输入端口断开，按 F 适应画布。「保存」可下载 `.baegraph` 或含插件配置的网页工程 JSON。刷新前请先保存，草稿只在当前标签页中。

网页使用同一套 Rust 核心编译成的 WebAssembly，本地生成 `.baeplugin`，无需上传工程或填写 API 密钥。无 WebGPU 时仍能编辑、导出。浏览器端执行图结构和表达式校验，最终着色器兼容性请在目标 BAE 中验证。

打开[脉冲光环](https://yukk1o.github.io/BAE-Enhanced/?template=pulse-ports)，右键 WGSL 节点的 `amount` 输出看灰度遮罩，再右键 `light` 看光色。再次右键同一端口即可回到最终输出。桌面版和网页都支持拖动参数、预览表达式草稿、切换分辨率和播放时间。图像输入使用示例彩环。详见[预览操作及 WebMCP 参数](WEB.md#实时预览)。

[脉冲光环](examples/pulse-ports.baegraph)示范了 WGSL 自定义端口。一个节点输出光色与混合系数，导出的插件自动提供速度、中心、相位和光色四个 BAE 控件。用网页的「控件设置 → 编辑端口」或 WebMCP 的 `wgsl_set` 更改端口，取消「公开」可以保留固定值。

[棱镜旋钮](https://yukk1o.github.io/BAE-Enhanced/?template=prism-dial)使用角度、复选框、下拉菜单和滑块。在节点卡片上直接调参，或打开「控件设置 → 编辑端口」，可以增删输入输出、设置控件并修改表达式。输入前缀后按 Tab 补全，按 Ctrl + Enter 应用。桌面增强版的节点面板也能打开此源图，双击 WGSL 节点编辑。

点击网页右上角的 WebMCP 可复制客户端配置。详细步骤、工具清单与表达式语法见 [WebMCP 与 WGSL](WEB.md)。

## 在原版试用时间混色

下载或克隆本仓库。在仓库根目录执行以下命令，`bae` 指你安装的 BAE 可执行文件。无需编译桌面集成版或安装 Rust。

```sh
bae plugin check plugins/time-mix
bae plugin pack plugins/time-mix -o TimeMix.baeplugin
bae plugin install TimeMix.baeplugin
```

重新打开 BAE，选中纯色层，在效果列表里搜索「时间混色」或 `Time Mix`。把速度设为 `0`，画面停在冷色。调到 `1` 并播放时间线，画面在冷暖两色之间往返。将工程交给其他人时，也请提供相同的插件包。需要移除时可运行 `bae plugin remove io.github.yukk1o.time-mix`，使用该效果的工程仍需要它才能正常渲染。

这是手写的 0.1.0 版。下面可以从相同的节点图生成 0.2.0 版。两者共享插件 ID 和效果 ID，安装新版会更新同一个插件。

## 导出节点图

在仓库根目录使用 Rust 工具链构建 `bae-graph`。下面的示例把[可调渐变](examples/published-gradient.baegraph)的两种颜色、两个位置和衰减值导出为原版效果控件。

```sh
cargo build --locked --release --bin bae-graph
target/release/bae-graph export examples/published-gradient.baegraph -o Gradient.baeplugin
bae plugin install Gradient.baeplugin
```

`export` 调用 BAE 自带的 `plugin pack` 校验和打包。可用 `--bae "完整路径/bae.exe"` 或环境变量 `BAE_EXE` 指定程序，默认从 PATH 查找 `bae`。导出不会自动安装，也不会覆盖已有文件。原版用户只需安装生成的插件。原生节点实例、工程关键帧和完整连线不会随插件导出，请保留节点源文件。

没有安装 BAE 时，用 `source` 将清单、WGSL 和中文翻译写入新目录。此步骤只做节点图和导出配置校验，发布前需用目标 BAE 检查。波浪扭曲要放在有画面内容的图层或光波效果之后。

```sh
target/release/bae-graph source assets/node-graphs/wave.baegraph -o Wave
bae plugin check Wave
```

### 为常量设置效果控件

图内已公开的渐变参数会自动导出。其他常量默认固定。可用[时间混色配置](examples/time-mix.export.json)给颜色和浮点常量指定参数。配置里的 `node` 指向节点 ID，`id` 是工程保存的参数编号。浮点参数需要 `range`，`multiplier` 为 `true` 时控件默认值为 1，按倍率调整原常量。

```sh
target/release/bae-graph export assets/node-graphs/time-mix.baegraph --profile examples/time-mix.export.json -o TimeMix-v2.baeplugin
```

本地试用默认从图 ID 派生插件 ID，效果 ID 为 `graph`，版本为 `0.1.0`。发布自己的效果时用 `--id com.example.glow --version 1.0.0` 或配置文件指定身份。命令行优先。复制节点图做另一款效果时要分配新的插件 ID。升级同一效果时保持插件 ID、`effect_id`、参数编号和类型稳定，递增版本号。含渐变的图保留编号 1 到 5，依次对应起始色、结束色、起点、终点和衰减。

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

通用问题从上游 `dev` 单独开分支，附最小复现和回归测试。增强版的节点依赖和品牌变更留在集成分支。网页工具通过浏览器 WebMCP 接入。独立 MCP 服务仍在规划中。

## 许可

本项目采用 [Apache-2.0](LICENSE)。部分节点签名、编译逻辑和示例改编自 [Kilonova](https://github.com/MAD-Producer/Kilonova)，保留其 [MIT 声明](assets/licenses/Kilonova.txt)。
