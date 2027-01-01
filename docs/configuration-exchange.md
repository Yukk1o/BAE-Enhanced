# 配置节点、原生图像图与 AEP 交换

编辑时保留 `.bae`。同一图层上，可以把效果的可动画参数组成配置，给类型起名后创建来源或只创建输入。拖动紫色端口可重新连接。配置来源的名称、接收参数组的名称和字段别名用于展示。输入按命名空间、类型键、效果及插件身份、参数 ID、参数匹配名、值类型、单位和枚举域校验。类型名按 Unicode NFC 规范化，保留大小写。连接只接受同层同类型的来源。字段顺序不影响连接。

## 本地两份 WGSL 样例

在 `examples/effect-tint.baegraph` 和 `examples/stardust-glow.baegraph` 中，图标识是 `id`，节点标识是 `nodes[].id`，端口标识是 `operation.inputs[].key`。直接连接的画面、邻域和坐标来自图内连线。它们没有独立可动画参数。`name`、`english_name`、`display_name` 和 `Strength` 都是显示名。不同图层上名字相同的控件可以各自有不同关键帧。

| 图与端口 | 类型、默认值与单位 | 增强版原生工程属性 | 本地默认导出插件及参数 |
| --- | --- | --- | --- |
| `effect_filter` 的 `filter.gain` | 浮点，默认 1，范围 0–4，无单位倍率 | `param:1226908430` | `local.fx.effect.filter/graph` 的 `101`、`p101` |
| `effect_filter` 的 `filter.tint` | RGBA，默认 `[1,1,1,1]`，归一化颜色。该着色器只乘 RGB，保留原透明度 | `param:1812696220` | 同上，`102`、`p102` |
| `stardust_glow` 的 `glow.gain` | 浮点，默认 0，范围 0–5，无单位强度 | `param:2048760439` | `local.fx.stardust.glow/graph` 的 `101`、`p101` |

原生实例的 `match_name` 是 `BAE Image Graph`。效果的 `state` 保存原始图文档。调用 `node_graph_apply` 后，按 `parameters` 的 `node`、`port` 取回 `id`、`attr` 和 `match_name`，在 `effects[0]` 路径上读写。参数匹配名为 `BAE Image Graph-` 接原生十进制 ID。不能按显示顺序或名称找参数。没有显式 `id` 时，`src/custom.rs` 的 `disk_id` 由节点标识和端口键生成高位 ID，改键前须迁移动画。`crates/bae-model/src/effect/image_graph/controls.rs` 负责实例类型和默认值，`crates/bae-motion/src/effect/graph.rs` 负责保存、归档及恢复旧动画。桌面工程锁的是 `eea18567`，用来打包的增强版核心是另一份源码，端口算法相同，插件导出代码有差异。

在增强版根目录运行 `cargo run --locked --offline --example port_profiles -- ../profiles-new` 可生成两份带 `wgsl_ids` 的身份表、清单和 WGSL。`src/plugin.rs` 优先使用已有表中的 ID，原生长 ID 不截断，默认从 101 分配短号，保留已退役编号。建议将表与发布版本一起保存。这里的 `0.1.0` 是示例的默认插件版本。不同效果可复用同一个短号，必须同时校验插件和效果身份。

## 旧发布文件不能自动换号

旧集成 `202621ab` 锁定 `eea18567`，与当前桌面依赖相同。该核心 `src/plugin.rs` 从第 67 行起使用 `local.baegraph.` 或 `local.baegraph-x.g`，第 308 行读取 `parameter.id`。旧版 `Options` 没有 `wgsl_ids`。新核心的 `local.fx` 示例表是独立发布身份。不要把新表覆盖旧 profile，也不要从 `101` 反推旧图。先归档原图、版本、原清单、profile 和原始 `wgsl_controls`，按图 `id`、节点 `id`、端口 `key` 联接。新样例另存的 `*.controls.json` 包含 `native_id` 和导出 `id`。端口重命名或旧元数据缺失时需要人工核对。

`bae-graph profile` 只创建新文件。对缺少映射、需要重新编号的旧默认插件名，导出会拒绝自动改号。命令行遇到未明确插件身份且没有 WGSL 表的旧 profile 时也需要明确新身份。自定义发布者命名无法从字符串判断年代，应比对原清单和版本再决定是否另发。不能用仅含新表的工程证明旧插件可回读。

Effect Tint 按通道乘增益与颜色，保留源 alpha。`ADBE Tint` 按亮度重映射端点。Stardust Glow 对四个邻域采样，再按 `1 − exp(−gain × x)` 计算，尚无证据支持换算到 `ADBE Glo2-0004`。两种图的普通 AEP 预检均要求保留源工程并建议预渲染，未自动替换为上述效果。

## 双插件的实际读写边界

原版 `dev 96bee3de` 的 `probe-output.txt` 第 34–65 行及 `pair.aep` 记录了两种插件同时写入 `Pair` 的 `Solid_1`。增强版安全模式可读取六个关键帧，但显示两个缺失效果占位符。定位参数要同时保存当前效果实例的 `PrimPath`、参数完整 `match_name` 和属性名。下表的相对路径以 `/comps/Pair/layers/Solid_1/effects/` 为根。复制实例应使用复制后的实际路径。

| 实例路径的末段 | 参数完整匹配名 | 属性名 | 首末值与原版中点 |
| --- | --- | --- | --- |
| `Effect_Tint` | `local.fx.effect.filter/graph-0101` | `param:0101` | 1 到 4，中点 2.5 |
| `Effect_Tint` | `local.fx.effect.filter/graph-0102` | `param:0102` | 白色到 `[0.25,0.5,0.75,0.5]`，中点 `[0.625,0.75,0.875,0.75]` |
| `Stardust_Glow` | `local.fx.stardust.glow/graph-0101` | `param:0101` | 0 到 5，中点 2.5 |

原版有定义时预检通过，三组键均按线性插值回读。没有定义时预检为 `NoPlugIn`，回读列出两个 `unknown`。回读的 `plugin:id` 和 `plugin:version` 均为空，源侧需另存清单身份和版本。旧图直接写普通 AEP 后，原版探针第 182 行以后的两个 `BAE Image Graph` 实例都只读到 `param:0001` 至 `param:0005`。这些占位字段无法映射回原生高位参数。不要把原生 ID、节点端口路径或显示名直接当作 AE 效果标识。

`python tests/plugin_exchange.py <增强版程序> <profiles> <graph_identities输出> <含探针与pair.aep的目录> <新输出目录>` 校验原版实证、清单、图身份及增强版回读。以上只验证 BAE 交换数据。AE 中尚无经验证的配套效果实现，不能据此保证滤镜可渲染。

## 普通 AEP 和插件路径

| 内容 | 普通 AEP | 继续编辑或交付 |
| --- | --- | --- |
| `CC Particle Systems II` 的发射率 `0001`、速度 `0010` | 无单位浮点，原始关键帧在目标下保留，连接后通过同层滑块直接取值 | 需要 AE 可用的 CC 效果。断开在 `.bae` 中恢复目标曲线 |
| 粒子类型 `0018` 和出生颜色 `0025` | 枚举为从 1 开始的选项编号，保留 3、8、16 等分隔项的位置。导出快照将受管菜单转为滑块并保护不可选项。颜色为 RGBA | 滑块不保留原菜单界面。用户手改表达式不自动重写 |
| 类型声明、配置卡、成组连线、画布布局 | 无法按原编辑结构无损保存 | 保留 `.bae`，AE 端恢复面板需要配套插件和共享数据，尚未验证 |
| 原生 `BAE Image Graph` 与 WGSL | 不能在普通 AEP 运行。即使输出文件存在也可能缺参数 | 预渲染并替换素材，或在 AE 中用可验证的兼容效果重建。`.baeplugin` 面向 BAE，不能直接作为 `.aex` 安装 |
| 第三方效果与私有状态、纹理引用、只读属性 | 不承诺可移植。缺控件、类型或表达式冲突时拒绝创建配置 | 另装对应 AE 插件，贴图使用图层引用。保留原工程和素材 |

在 `tests/graph_identities.py` 中核对桌面实际字段和中英文导出提示。`tests/configuration_legacy.py` 使用旧工程副本，逐项检查原曲线、手改表达式、输入声明、拒接前后工程状态、同层复制和回跳帧。`tests/configuration_ports.py` 则从空工程创建示例。BAE 自读 AEP 与 AE 实机结果应分开报告。

## 为什么当前桌面版只写出五个占位参数

两个原生样例均由 `.bae` 新建，三个 WGSL 端口均为默认静态值。`prim_get` 显示图 `state` 和自定义 `param:*`，没有实例 `definition`，也没有可沿用的导入 AEP 插件定义。当前快照的写出流程如下。

1. `bae-host/src/aep.rs` 的 `made` 构造交换快照。`AppEffects::def` 通过 `bae-effects/src/registries.rs` 的 `ae_effect_lookup` 按 `match_name` 调用 `effects.def(name)`。编辑器的 `instance_def(stage, effect, match_name)` 会读图布局，AEP 全局查询没有调用该方法。
2. `bae-interop-ae/src/aep/write/definitions.rs` 的 `Definitions::of` 会优先读实例定义，非内置 AE 效果还可使用合适的项目保留定义。两个样例退回全局定义。`bae-effects/src/categories/generate/image_graph.rs` 的 `register` 仅注册 `Control::ALL`。锁定的核心 `src/lib.rs` 将五项定义为 ColorA、ColorB、Start、End、Falloff。
3. `write/effects.rs` 的 `misfit` 和 `plan` 对未在定义中找到的参数返回问题编号。`write/check.rs` 的 `parameters_left_out` 收集这些编号。有损写出时，`write/leave_out.rs` 移除对应属性，`made` 再交给 `aep::encode`。这解释了为什么命令有警告且仍然生成 AEP，原版回读却只看到五项。

这里的缺口是实例定义没有传到这条写出路径。当前增强版插件包生成器限制短号至 `9_999_999`，这个约束不适用于所有 AEP 写出。原版组另已验证十位参数号的回归用例，不能按数字长度诊断旧图丢参。此处仅依据当前源码路径与输入输出核对，没有修改原版写出器。

## 上游覆盖范围与交付决定

如果上游同意并发布 #3603 的 AEP 导出兼容改动，增强版复用其方案。确认覆盖的效果免做独立 `.aex`。差距按效果、参数定义、动画和 AE 实机结果逐项核对，未确认的部分待定。保留既有 AEX 代码和设计，不提前依赖未发布接口。CC Particle Systems II 的两份普通 AEP 在 AE 26.0x67 内同帧比对通过，只证明该内置粒子路径。WGSL 在 AE 的效果执行、配置节点面板和编辑元数据恢复仍未验证。
