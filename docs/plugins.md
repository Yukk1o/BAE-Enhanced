# 原版 BAE 插件指南

## 安装网页导出的插件

打开[在线编辑器](https://yukk1o.github.io/BAE-Enhanced/?template=pulse-ports)，点击「导出插件」，检查插件 ID 和版本，下载 `.baeplugin`。在下载目录执行安装命令。如果 `bae` 没有加入 PATH，请用实际可执行文件的完整路径替代命令中的 `bae`。

```sh
bae plugin install pulse_ports.baeplugin
```

重新打开 BAE，在纯色层上添加「脉冲光环」，播放时间线，在效果控件中调节速度和光色。需要继续编辑连线时，记得另存 `.baegraph`。如果修改了插件身份等设置，可另存网页工程 JSON。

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

含「合成摄影机」的图依赖实时合成数据，网页和命令行会阻止导出。要在原版中跟随镜头，可用[摄影机跟随光环和表达式](camera.md#用摄影机控制光环)。

在仓库根目录使用 Rust 工具链构建 `bae-graph`。下面的示例把[可调渐变](../examples/published-gradient.baegraph)的两种颜色、两个位置和衰减值导出为原版效果控件。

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

### 保留动画参数的编号

同一效果更新后，旧工程要靠插件 ID、效果 ID 和参数编号找回关键帧。请把导出配置和节点图一起保存。网页中选择「保存网页工程 .json」即可保留两者，单独的 `.baegraph` 只保存原生节点图。

命令行首次导出时，先生成一份配置。下面用「脉冲光环」制作自己的效果。

```sh
bae-graph profile examples/pulse-ports.baegraph --id org.example.glow --version 1.0.0 -o glow-v1.json
bae-graph export examples/pulse-ports.baegraph --profile glow-v1.json -o Glow.baeplugin
```

增加端口后，用上一版配置生成新配置。旧文件会保留。

```sh
bae-graph profile examples/pulse-ports.baegraph --profile glow-v1.json --version 1.1.0 -o glow-v2.json
bae-graph export examples/pulse-ports.baegraph --profile glow-v2.json -o Glow-v2.baeplugin
```

- 为兼容 BAE 的 `.aep` 读写，`插件 ID/效果 ID` 合计最多 31 个 ASCII 字符，包含斜杠。手填的 ID 超长时，导出器会提示修改。
- `wgsl_ids` 按节点 ID 和端口键名保存插件参数编号。编号为 1 到 9999999 的整数。新编号从 101 开始分配，跳过已占用的编号。接线、隐藏或删除控件后请保留旧记录，避免旧动画绑定到新控件。
- 改显示名、排序或默认值可继续用原配置。改键名时请同步修改配置里的对应键名，保留原编号和控件类型。旧导出器生成的长编号不会自动转换已有工程。更换编号时请另取插件 ID，旧工程继续使用旧插件。
- 「棱镜旋钮」和「脉冲光环」的示例配置分别见 [prism-dial.export.json](../examples/prism-dial.export.json) 和 [pulse-ports.export.json](../examples/pulse-ports.export.json)。做自己的插件时请换用自己的 ID。

### 为常量设置效果控件

已公开的渐变参数和[未接线的 WGSL 公开输入](controls.md#哪些端口会出现)会自动导出。其他常量默认固定。可用[时间混色配置](../examples/time-mix.export.json)给颜色和浮点常量指定参数。配置里的 `node` 指向节点 ID，`id` 是工程保存的参数编号。浮点参数需要 `range`，`multiplier` 为 `true` 时控件默认值为 1，按倍率调整原常量。

```sh
target/release/bae-graph export assets/node-graphs/time-mix.baegraph --profile examples/time-mix.export.json -o TimeMix-v2.baeplugin
```

本地试用默认从图 ID 派生插件 ID，效果 ID 为 `graph`，版本为 `0.1.0`。发布自己的效果时用 `--id com.example.glow --version 1.0.0` 或配置文件指定身份。命令行优先。复制节点图做另一款效果时要分配新的插件 ID。升级同一效果时保持插件 ID、`effect_id`、参数编号和类型稳定，递增版本号。含渐变的图保留编号 1 到 5，依次对应起始色、结束色、起点、终点和衰减。

[网页节点和控件](../WEB.md) · [摄影机联动示例](camera.md) · [返回首页](../README.md)
