# 网页编辑器与 WebMCP

## 制作第一个效果

打开[流光环](https://yukk1o.github.io/BAE-Enhanced/?template=tidal-light)，点击预览下方的播放按钮。选中「环形坐标」，横拖蓝色的「半径」数值，按住 Shift 微调。选中「双色映射」可换颜色。满意后，点右下角「导出插件」。

用左上角的示例菜单切换节点图。「保存」可下载 `.baegraph` 或包含导出配置、控件编号和预览镜头的网页工程 `.json`。刷新前请先保存，草稿只在当前标签页中。

网页使用同一套 Rust 核心编译成的 WebAssembly，本地生成 `.baeplugin`，无需上传工程或填写 API 密钥。无 WebGPU 时仍能编辑、导出。浏览器端执行图结构和表达式校验，最终着色器兼容性请在目标 BAE 中验证。

[棱镜旋钮](https://yukk1o.github.io/BAE-Enhanced/?template=prism-dial)使用角度、复选框、下拉菜单和滑块。在节点卡片上直接调参，或打开「控件设置 → 编辑端口」，可以增删输入输出、设置控件并修改表达式。输入前缀后按 Tab 补全，按 Ctrl + Enter 应用。桌面增强版的节点面板也能打开此源图，双击 WGSL 节点编辑。

导出后的安装步骤见[插件指南](docs/plugins.md)。要接入 AI，点击网页右下角的 WebMCP 复制客户端配置。

## 编辑节点图

| 操作 | 方法 |
|---|---|
| 添加节点 | 点「添加节点」或在空白处右键，输入名称，方向键选择，回车添加 |
| 连接与断开 | 在同类型端口之间拖线或依次单击两个端口。右键输入端口断开，右键输出端口预览 |
| 批量编辑 | Shift 点选或从空白处框选。点工具栏的框选按钮可连续点选。拖动选区能整体移动 |
| 复制与整理 | Ctrl + C / V 在当前页面复制粘贴，Ctrl + D 创建副本。只复制选区内的连线，颜色输出不能复制。整理按钮按连线方向重新排布 |
| 查看与定位 | 拖动空白处平移，滚轮或双指缩放，F 适应画布。点击节点标题旁的箭头折叠，拖动侧栏分隔线调整宽度 |
| 保存与撤销 | Ctrl + S 保存，Ctrl + O 打开，Ctrl + Z / Y 撤销或重做。macOS 可用 Command 代替 Ctrl |

### 从 WGSL 提取效果控件

1. 在「流光环」里双击「液态扰动」，切到 `strands` 输出。也可以直接在右侧参数区点击对应的表达式。
2. 选中开头的 `430.0`，点「提取为控件」。输入键名 `density` 和显示名称「线条密度」。
3. 点「添加到草稿」，检查画面后「应用更改」。调节新滑块，导出的插件也会在原版 BAE 的「效果控件」中显示它。

支持数值、常量 `vec2f`、`vec3f` 和分量在 0 到 1 之间的 `vec4f`，分别生成滑块、二维点、三维点和颜色。使用[单表达式示例](https://yukk1o.github.io/BAE-Enhanced/?template=aurora)时直接点「提取并应用」。此时会转为命名端口，保留原来的颜色连线。不要只选一个数值的一部分。

## 接入浏览器

在支持 stdio MCP 的客户端中添加以下服务器。示例使用本机的 Node.js、npm 和 Chrome，按 [Chrome DevTools MCP 文档](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md#webmcp)启用实验工具。配置只需要在自己的客户端中添加一次。首次运行 `npx` 会下载指定版本。

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": [
        "-y", "chrome-devtools-mcp@1.17.0", "--isolated",
        "--categoryExperimentalWebmcp", "--chromeArg=--enable-features=WebMCP",
        "--no-usage-statistics", "--no-performance-crux"
      ]
    }
  }
}
```

重启客户端，让助手在它启动的独立 Chrome 窗口中打开[网页编辑器](https://yukk1o.github.io/BAE-Enhanced/)。请在同一标签页中编辑。绿色指示灯表示网页已向浏览器注册工具。GitHub Pages 地址是网页地址，客户端通过 Chrome DevTools MCP 与该标签页交互。该服务器还可以操作其浏览器实例中的其他页面，请只在可信客户端中使用，避免在这个独立窗口中登录私人账户。

可以直接把这段话发给助手。

> 打开 https://yukk1o.github.io/BAE-Enhanced/?template=aurora，等页面右下角的 WebMCP 指示灯变绿，再用 list_webmcp_tools 获取这个页面的工具。用 execute_webmcp_tool 调用 graph_get，读取 aurora 节点。把表达式里的时间倍率改为 2，保留颜色输入。在 0 秒和 0.5 秒预览，验证后导出插件。

如果浏览器未提供 [WebMCP API](https://developer.chrome.com/docs/ai/webmcp/imperative-api)，仍可手动操作。请确认客户端启动参数、页面 ID 和标签页一致。`execute_webmcp_tool` 的 `input` 是字符串化的 JSON。WebMCP 只在页面打开时可用，工具调用不需要远程后端。

## 让 AI 只改选中的节点

在「流光环」里选中「液态扰动」，点击右下角 WebMCP →「复制局部编辑指令」，粘贴给已连接此标签页的助手，补充需求。例如「把条纹变疏一点，给我一个线条密度滑块。先预览，等我确认」。在网页点「查看 AI 修改」，对比同一时刻的画面，可直接应用或放弃。

客户端先读 `selection_get`，将返回的 `selectionId` 代入以下 `selection_preview` 请求。这个示例提取常量再调节新滑块。

```json
{
  "selectionId": "替换成实际选区 ID",
  "seconds": 0.18,
  "divisor": 2,
  "edits": [
    {"op":"extract","node":"flow","output":"strands","literal":"430.0","key":"density","name":"线条密度","english_name":"Density","range":[40,800]},
    {"op":"set","node":"flow","key":"density","value":180}
  ]
}
```

预览需要 WebGPU，返回 `before.png`、`after.png`、`controls` 和一次性的 `previewId`。用户也可以让助手用 `selection_apply` 传入该编号应用。改动合为一步撤销。换选区、修改工程、放弃或重新预览后，旧编号会失效。

一次可提交 1 到 64 项修改。用 `set` 改未接线的数值或向量，用 `expression` 改一个输出的表达式，用 `extract` 公开控件。同一常量多次出现时，用 `occurrence` 指定第几次，从 1 开始。选区限制只约束这三个局部工具，完整编辑工具仍可操作整张图。

## 21 个工具

| 用途 | 工具 |
|---|---|
| 读取图、检查连线、列出带类型的端口 | `graph_get`、`graph_validate`、`node_list` |
| 切换示例、替换完整有效图、撤销 | `graph_template`、`graph_replace`、`graph_undo` |
| 创建、改属性、移动、删除 | `node_create`、`node_set`、`node_move`、`node_remove` |
| 读取选区、预览局部修改、应用预览 | `selection_get`、`selection_preview`、`selection_apply` |
| 定义 WGSL 输入和输出 | `wgsl_set` |
| 连接、断开输入 | `node_connect`、`node_disconnect` |
| 发布渐变参数、设置常量控件和插件身份 | `parameter_publish`、`profile_set` |
| 切换网页镜头、调节机位或整体偏移 | `camera_set` |
| 按端口、时间和分辨率预览 PNG，或请求浏览器下载 | `graph_preview`、`plugin_export` |

分步编辑期间可以存在未连接节点。错误的类型和循环连线会被拒绝。导出前需有唯一的颜色输出，所有节点均参与计算。工具返回的名称、源图和表达式属于用户数据。`plugin_export` 只发起浏览器下载，不会自动安装，下载位置和权限由浏览器管理。

## 实时预览

在桌面增强版的「窗口 → 节点图」里打开左上角模板菜单，选择「脉冲光环」。也可以直接打开[网页示例](https://yukk1o.github.io/BAE-Enhanced/?template=pulse-ports)。

1. **查看分支**。右键 `amount` 输出，预览区会显示灰度遮罩。右键 `light` 查看光色。再次右键同一输出，或在预览下拉框中选择「最终输出」，就能回到合成结果。「跟随选择」取所选节点的第一个输出。没有输出的节点会回到最终结果。
2. **试调参数**。先拖动时间条或播放，再调整速度 `rate`。桌面上点击「应用更改」后才会把 WGSL 草稿记入撤销记录。网页拖动滑块时实时预览，松手提交一次。表达式编辑出错时，预览区会保留最后一次成功的画面并提示错误。网页关闭编辑框即可放弃未应用的更改。
3. **调整大小和清晰度**。单击「预览」折叠或展开，拖动时间条下方的分隔线调整高度，双击复原。可选完整、1/2、1/4 三种分辨率，分别为 960 × 540、480 × 270、240 × 135。预览默认循环 10 秒，时间基准为 30 fps。三个摄影机示例与桌面工程一致，循环 6 秒，时间基准为 24 fps。分辨率只改变采样密度，像素坐标和 `Resolution` 以完整画面为准。

预览仅计算目标端口所依赖的节点。未接到最终输出的分支也可以预览，分支自身需要满足输入和类型要求。标量显示为灰度，二维向量映射到红绿通道，三维向量映射到 RGB，颜色保留透明度。网页使用内置彩环作为「示例输入」。[桌面集成版](docs/desktop.md#图层预览)可在节点面板直接查看实际图层、前序效果和关键帧，也能跟随合成时间。保存和插件导出仍会校验整张图。

给 `graph_preview` 传入以下参数，即可查看第 0.25 秒的灰度遮罩。

```json
{
  "seconds": 0.25,
  "output": { "node": "pulse", "port": "amount" },
  "divisor": 4
}
```

三个参数均可省略。省略 `output` 时取最终输出，省略 `seconds` 时取面板当前时间，`divisor` 可选 `1`、`2` 或 `4`，默认为 `1`。返回的 `width` 和 `height` 是渲染尺寸，`png` 是 160 × 90 的 PNG 数据 URL，`sampled` 表示是否用到示例输入。工具只读取已提交到编辑器的节点图，不改变当前端口、播放状态和时间。失败时会返回错误，不会把上次的预览当作新结果返回。

## WGSL 节点

### 摄影机和矩阵

打开[日蚀扫描波](https://yukk1o.github.io/BAE-Enhanced/?template=camera-pulse)，按播放，或在预览里拖动镜头。参见[在网页中调节镜头](docs/camera.md#在网页中调节镜头)。

用 WebMCP 时，先调用 `graph_template`，将 `name` 设为 `camera-pulse`、`camera-grid` 或 `camera-target`。用 `graph_preview` 采样时，结果中的 `camera` 给出该时刻的机位。以下参数可通过 `camera_set` 设置手动镜头，`focal_mm` 单位为毫米，`roll` 单位为度。

```json
{"camera":{"mode":"manual","position":[480,180,-900],"target":[480,320,1200],"focal_mm":40,"roll":0}}
```

将 `mode` 设为 `grid`、`pulse` 或 `target` 可以切换运镜，`default` 恢复默认视角。调节预设的整段镜头时，可给 `camera` 增加 `offset`。以下示例让整段运镜沿 X 轴平移 80。省略 `offset` 可恢复原运镜。

```json
{"camera":{"mode":"grid","offset":{"position":[80,0,0],"target":[80,0,0],"focal_mm":0,"roll":0}}}
```

旧工程的运镜关键帧可用「打开」导入网页工程，再播放和另存。网页不提供关键帧编辑，`camera_set` 与 `graph_replace` 不接受 `mode: "keys"`。

网页工程 JSON 保存模拟镜头。`.baegraph` 在桌面增强版中读取真实的合成摄影机。此类图的 `graph_validate` 返回 `nativeOnly: true`，无法通过 `plugin_export` 导出。

`camera.view_projection` 可连接到 `project_point.matrix`。WGSL 的 `mat4` 输入必须接线，省略 `default`、`expose` 和 `id`。支持矩阵相乘、与四维向量相乘、`transpose` 和常量列索引。具体坐标和端口见[摄影机指南](docs/camera.md#在-wgsl-中使用矩阵)。

### 自定义端口与效果控件

打开「脉冲光环 · WGSL」示例或调用 `graph_template` 并传入 `{"name":"pulse-ports"}`。使用 `graph_get` 读取节点图，在 `pulse` 节点上调用 `wgsl_set`。下面这组参数保留了示例的两个输出和全部下游连线，换成速度与颜色两个输入。

```json
{
  "id": "pulse",
  "inputs": [
    {"key":"rate", "type":"float", "default":1.5, "range":[0,6], "name":"速度", "english_name":"Speed"},
    {"key":"tint", "type":"color", "default":[0.1,0.8,1,1], "name":"光色", "english_name":"Tint"}
  ],
  "outputs": [
    {"key":"light", "type":"color", "expression":"tint"},
    {"key":"amount", "type":"float", "expression":"0.5 + 0.5 * cos(uv.x * 12.0 - time * rate)"}
  ]
}
```

`wgsl_set` 一次替换全部端口。已有连线的端口必须保留原键名和类型，错误修改不会生效。只改一个默认值可用 `node_set` 传入 `{"id":"pulse","key":"rate","value":2}`。创建节点时在 `node_create.operation` 内填入 `kind: "wgsl"` 和同样的 `inputs`、`outputs`。每个节点允许 0 到 32 个输入和 1 到 16 个输出。键名用英文字母开头，仅含英文字母、数字和下划线，最长 48 个字符，同一方向不能重名。`uv` 与 `time` 为保留名。输出表达式只能引用输入与内置变量。

| 类型 | 默认值 | 导出的 BAE 控件 |
|---|---|---|
| `float` | 数字，可指定包含默认值的 `range` | 浮点滑块 |
| `vec2` | 两个数字 | 二维点 |
| `vec3` | 三个数字 | 三维点 |
| `color` | 0 到 1 的 RGBA 数组 | 带 Alpha 的颜色 |
| `mat4` | 必须接线 | 无控件，按列传递 4 × 4 矩阵 |

有默认值的未接线输入会自动公开，`expose: false` 可以隐藏它。无默认值的输入必须接线。接线会暂停导出该控件，断线后恢复先前的默认值和编号。点控件使用图层像素数值，表达式自行决定坐标含义。示例将中心设为 `[0.5,0.5]` 并按 UV 解释。

对可导出的图，`graph_validate` 返回控件总数 `controlCount` 和自动公开的 `wgslControls`。`id` 是插件参数编号，`native_id` 是增强版原生端口编号。保存网页工程或传回 `graph_get` 中的 `options.wgsl_ids`，便能在调整端口后继续使用旧编号。调用 `profile_set` 时省略这份映射会沿用当前记录。

为兼容 `.aep`，`插件 ID/效果 ID` 合计最多 31 个 ASCII 字符，插件参数编号从 1 到 9999999。含渐变的图保留 1 至 5。参见[保留动画参数的编号](docs/plugins.md#保留动画参数的编号)。当 `valid` 为真、`nativeOnly` 为假时，先用 `graph_preview` 检查效果，再用 `plugin_export` 下载插件。

### 单表达式节点

WGSL 表达式以 `uv` 和 `time` 为输入，WGSL 滤镜还可以读取上游 `color`。表达式可以分行写，返回直通 Alpha 的 sRGB `vec4f`，末尾不加分号。例如，下面的滤镜保留透明度并随时间调节亮度。

```wgsl
vec4f(color.rgb * (0.7 + 0.3 * cos(time + uv.x * 8.0)), color.a)
```

通过 `node_set` 编辑示例可传入以下参数。

```json
{"id":"aurora","key":"expression","value":"vec4f(color.rgb * (0.7 + 0.3 * cos(time * 2.0 + uv.x * 8.0)), color.a)"}
```

`uv` 是归一化二维坐标，`time` 以秒为单位。支持四则运算、负号、括号、向量分量、`vec2f`、`vec3f`、`vec4f`，以及 `sin`、`cos`、`abs`、`fract`、`floor`、`ceil`、`sqrt`、`saturate`、`exp`、`sign`、`round`、`length`、`normalize`、`dot`、`distance`、`min`、`max`、`pow`、`step`、`atan2`、`mix`、`clamp`、`smoothstep`。单条表达式限 2048 ASCII 字节，嵌套和运算数量受限。暂不支持语句、函数定义、循环、纹理操作和自定义绑定。避免除零和无效数学定义域。

单表达式 WGSL 节点从 v4 开始支持，自定义端口从 v5 开始支持，摄影机、投影点和矩阵端口使用 v6。新版桌面增强版可打开这些源图。在节点上调整数值、颜色、开关和菜单，或双击节点进入侧栏。「参数」用来调节默认值和表达式，「控件设置」用来管理端口。两处共享一份草稿，点「应用更改」后再更新图层。桌面面板里的默认值随节点图保存。不含实时摄影机的兼容节点图可以通过网页或命令行导出 `.baeplugin`，安装后在原版效果控件中调节。

### 控件类型和代码编辑

选中 WGSL 自定义端口节点，在「参数」页调节数值，点击输出行可以编辑对应的表达式。蓝色表示数值，紫色表示向量，橙色表示矩阵，绿色表示颜色，青色方块表示图像。已接线的端口显示为实心。窄屏下可以切换「输出预览」与「节点属性」。

打开「控件设置 → 编辑端口」。可以直接添加、删除端口，选择类型、默认值、范围和显示名称。已连接的端口要先断线才能更名或换类型。修改表达式时支持语法高亮、输入名与函数补全。网页使用方向键和 Tab 选择建议，按 Ctrl + Enter 应用。错误包含输出键名、行号和列号。仍可从「编辑端口 JSON」指定固定编号与英文名称。

`control` 仅用于设有数值默认值的 `float` 输入。表达式里使用的都是浮点数，`control` 决定原版插件如何展示该值。示例见 [棱镜旋钮](examples/prism-dial.baegraph)。

| `control` | BAE 控件 | 数据约定 |
|---|---|---|
| `slider` 或省略 | 滑块 | 可设置 `range`，例如 `[0,6]` |
| `angle` | 角度 | 度数，三角函数使用弧度，可乘以 `0.0174533` |
| `checkbox` | 复选框 | `0` 关闭，`1` 开启 |
| `popup` | 下拉菜单 | `choices` 为选项名称数组，`default` 为从 1 开始的整数编号 |

已用于工程的下拉选项请只在末尾追加，原来的编号会用于关键帧。

## 本地构建

在仓库根目录执行下面的命令，再打开本地服务器地址。网页运行时无需 npm 依赖。托管时发布 `_site` 内容，要求 HTTPS 或 localhost。

```sh
rustup target add wasm32-unknown-unknown
node tools/build-web.mjs
node tests/web.mjs
python -m http.server 8080 --bind 127.0.0.1 --directory _site
```
