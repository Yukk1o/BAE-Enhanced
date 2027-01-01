# 在同一张图里控制粒子和 WGSL

在桌面预览版打开 `Mixed-Canvas.bae`，进入「窗口 → 节点图」。`Strength` 的一条曲线同时控制粒子的发射率和下游滤镜的增益。粒子的出生颜色也连到了滤镜，调一次颜色就能改变两处。

拖到第 24 帧。两处的强度都是 `0.8`。单击 `Birth Rate`，选择「改为偏移」，发射率变为 `1.4`，滤镜增益还是 `0.8`。选择「改为直读」恢复联动。断开发射率后，目标恢复原值 `0.6`，原来的三枚关键帧仍留在 `Strength` 上。

## 自己搭一张图

1. 给纯色层添加 **CC Particle Systems II**，或打开示例工程的 `Vortex` 合成，选中 `Sparks` 图层。
2. 在「效果控件」里右击效果标题。新效果选「创建效果节点…」，示例里已经有节点，选「打开效果节点」。
3. 勾选 `Birth Color`、`Particle Type` 和 `Velocity`，点「创建节点」。之后可用「编辑输入」增减参数。
4. 从圆形端口拖到空白处新建对应的控制器。单击已接线的输入，在底栏选颜色、换粒子类型或给速度偏移打关键帧。
5. 选中粒子节点，点「接入 WGSL 滤镜」。滤镜读取这一层在当前位置的画面。选中图层后还可以从「图层属性」添加不透明度，将它分别拖到同单位的数值输入和 WGSL 的增益。已经接线的输入要先断开。
6. 框选节点，点「封装选区」。在「公开输入」和「公开输出」里勾选要展示的端口，填写易懂的名字。跨边界的连线会保留。展开或解组不会改变画面。

图像线跟随同层的实际效果顺序。拖线需要移动效果时，先检查新旧顺序再确认。控制器和图层属性只输出值。`Property-Canvas.bae` 演示用不透明度驱动两处输入，`Two-Layers.bae` 演示复制图层后独立编辑。

## 用参数组整理一个效果

打开 `Particle-Modules.bae`，点 CC Particle Systems II 上带文件夹的「发射器」行，再点「编辑参数组」。在「名称与排序」里把 `Birth Rate` 改成「每秒发射量」，用行尾箭头调整顺序，点「应用」。原来的控制器和动画仍在。取消勾选「名称与排序」可以增减参数。

选中效果标题，点「新建参数组」，勾选属性并命名。标题右侧显示所属图层。文件夹旁的数字是组内参数个数。卡片上编辑的就是原效果的参数。把一组命名为「发射器」不会多生成一套粒子。移动卡片只改变排版，解散参数组会把参数移回原效果，保留动画和连线。

参数名前的图标表示类型。列表表示枚举，井号表示数值，水滴表示颜色。单击参数行可以编辑属性，拖动卡片边缘的圆点可以接线。方块表示当前不能接线。缩小时指向参数可以查看类型。图层引用和图像分别传递图层选择和画面，不能混接。

### 用一根线控制多个参数

1. 打开 `Parameter-Groups.bae`，选中「发射器」标题，在左下角点「创建配置节点」。填写类型名「发射参数」，检查发射率和初速度两个字段，点「创建并连接」。只想先准备接收端时选「仅添加输入」。
2. 打开已接好的 `Configuration-Ports.bae`，移到第 24 帧。点发射器上的「初速度」可以改关键帧。点粒子效果上的「发射器」输入，再点「断开配置」。发射率和初速度从 `0.81`、`0.38` 恢复到 `1.05`、`0.29`。把紫色输出拖回原输入，两条动画一起接回。
3. 要让同层另一个相同效果跟着变化，给它复制这组参数，再连接同一个紫色输出。复制分组只带类型声明。直接点击「创建并连接」会为它新建独立来源。

类型键由插件 ID 和类型名组成，例如 `bae.builtin:发射参数`。同名还需匹配效果、字段、单位和枚举选项。给来源改名不会改变类型。全部断开后可以选来源标题，点「拆为控制器」，每个控制器的关键帧都会保留。要更换字段，先断开再移除配置端口。

配置只使用可动画且没有其他表达式或连线的公开参数。贴图仍用图层引用。修改过表达式时，选「保留手动修改并断开」只会解除其余受管连接。配置节点保存在 `.bae` 中，普通 AEP 仅交换效果、控制器和动画。新配置示例尚未在 AE 实机验证。

普通 AEP 不保留配置类型与成组连线。涉及 WGSL 时，请先阅读[端口标识与工程交换说明](configuration-exchange.md)，保留原工程，并预渲染无法交付的图像效果。

### 只复制分组，保留目标动画

打开 `Apply-Modules.bae`，在 `Vortex` 合成中打开「窗口 → 节点图」。左边 `Sparks` 已经拆成三张卡，右边 `Second` 有自己的发射率、初速度和颜色动画。

1. 点右边 `Second` 连接的 **CC Particle Systems II** 标题。
2. 在底栏打开「复制分组」，找到 `Sparks`，选「复制全部分组」。
3. 拖到第 24 帧。右边仍是蓝色旋涡，发射率为 `0.81`，左边为 `1.05`。在主菜单选一次「编辑 → 撤销」，右边的三张卡一起收回。节点图顶部的撤销箭头只管理图像草稿。

同一合成内的同款效果可以复制组名、成员、顺序和别名。复制后各自编辑，目标的数值、贴图、动画和接线都保留。如果一个参数已在其他组里，可以单独复制没有冲突的组。`Module-Set.bae` 是复制后的参照。

### 把两张图排成贴图序列

打开 `Texture-Sequence.bae`，在 `Sprites` 合成的第 0 帧和第 1 帧分别查看星形和圆环。把 `Star` 的顶点数改成 8，再回到 `Sprites`，第一帧会跟着变。这个示例只用 BAE 内置形状。

自己搭时，先把素材加到同一合成。选中素材层，在「图层属性」中选「贴图图层」。选中一张贴图卡，点「创建贴图序列」，再勾选其他来源，确认播放顺序。新序列可连到支持图层输入的效果。

每张素材取源项目的第 0 帧。选择相同尺寸、相同像素长宽比的预合成、静态图片或纯色层。要把外层效果和变换一起放进去，先预合成。创建序列只会新增一个预合成和底部的隐藏素材层，接线可以单独撤销。

两张图组成的序列只有两帧。用作粒子贴图时，取样方式由目标效果决定。如果按合成时间直接播放，第 2 帧起就没有源图了。第三方效果的[兼容性记录](aex/texture-layers.md)和[已知轮廓差异](https://github.com/FELIXDAD/BetterEffects/issues/3482)单独列出。

## 找到适合的节点

右击画布空白处，选择「摄影机与空间」，或直接搜索「摄影机」。除了合成摄影机，还可以找到把三维点投到画面上的「投影点」。搜索「摄影机 point」可以直接定位它。需要从一个端口继续接线时，将线拖到空白处，菜单只列出能接收该类型的操作。上下键选择，回车插入。

## 给封装留一个可接线的输入

打开 `Grouped-Inputs.bae`，选中 `Sparks` 图层，在节点图找到「星尘」。第 24 帧的发射量和亮度都跟随 `Strength`，读数为 `0.8`。出生颜色由左侧的颜色节点驱动。把它的输出再拖到「着色」，同一个颜色就能同时控制粒子和下游滤镜。可对照 `Grouped-Linked.bae`。撤销后滤镜恢复默认色，粒子原来的颜色动画还在。

点「星尘」标题，再点「编辑封装」。例如把「初速度」改为「喷射速度」，应用后还是原来的三枚速度关键帧。带链接图标的行连到了组外，断开外部连线后才能取消公开。未连线的参数即使在原卡片上隐藏，也可以从这里选中。修改端口名称不会改动效果控件的原名。

## 同时控制发射率和辉光

在 `Stardust-Glow.bae` 的第 24 帧，`Strength` 同时驱动 `Birth Rate` 和[星尘辉光](../examples/stardust-glow.baegraph)的 `gain`。原层两处都是 `0.8`。隐藏 `Sparks` 并显示 `Sparks Copy`，副本两处都是 `0.4`。只断开增益，辉光消失，发射率继续跟随强度。撤销后恢复连线。

## 接线会怎样改变动画

| 控件 | 新建控制器时 | 复用已有控制器时 |
| --- | --- | --- |
| 数值、角度、二维点、三维点 | 从零偏移开始，原曲线继续播放 | 同层宿主输入默认叠加偏移，选中后可单独切为直读 |
| 图层属性、WGSL 公开输入 | 使用已有来源 | 按类型和单位直读，不透明度除以 100 |
| 颜色、开关 | 复制原值和整条动画曲线 | 跟随控制器的当前值和动画 |
| 下拉菜单 | 复制选项及关键帧，保留分隔线的编号 | 仅允许相同效果、相同参数、相同选项及顺序 |
| 静态的源图层选择 | 接「贴图图层」圆点，也可在原生控件里选取 | 改接会替换图层选择，断开设为「无」 |
| 蒙版或受限制的图层引用 | 点方形标记旁的参数，在原生控件里选取 | 不接数值线 |

方形标记也可能表示参数受保护。已有表达式即使被停用也不会被覆盖。手动改写连接生成的表达式后，选择「移除记录」可保留手写内容。

## 保存与交换

`.bae` 工程保留布局、封装、端口顺序、连接和关键帧。复制整个图层后，副本使用自己的控制器。明确取自其他图层的属性仍指向原来源。[滤镜源文件](../examples/effect-tint.baegraph)可单独编辑，完整的宿主连接保存在工程里。

普通 AEP 通过内置表达式控制传递动画。节点创建的菜单在导出副本里用滑块表示，按原菜单从 1 开始的编号选择。输入小数、越界值或分隔项编号时，目标读取当前帧的原动画。未改过位深的 BAE 工程按默认 16 位导出，手动选过的位深保留。请保留 `.bae` 源工程，以便继续编辑菜单和接线。

[菜单](https://github.com/Yukk1o/BAE-Enhanced/discussions/3#discussioncomment-20922979)和[颜色与开关](https://github.com/Yukk1o/BAE-Enhanced/discussions/3#discussioncomment-20923604)普通 AEP 示例已在 After Effects 26.0 实测，打开时无须加载增强插件。比较画面时先核对两份工程的位深。混合画布和 WGSL 实时渲染尚未在 AE 验证。

第三方效果需要自行安装与授权。Mir 已在 BAE 验证数值联动。Particular 2027.0.0 在 BAE 验证了控制器、参数分组、贴图替换和源图形修改。普通 AEP 保留原生效果与图层引用。要继续编辑分组布局，保留 `.bae` 工程。AE 只验证过手排的贴图序列，自动生成的新样例未验证。

## 通过 MCP 操作

| 工具 | 用法 |
| --- | --- |
| `effect_node_describe` | 传入 `effect` 实例路径，读取参数 ID、分组、类型、可用性和同层控制源 |
| `effect_node_inputs` | 给 `effect` 传入有序的 `inputs` ID 列表。清空列表可移除已断线的节点接口 |
| `effect_node_module` | 指定 `effect`、`name`、`inputs` 和可选的 `aliases`（参数 ID 字符串到显示名的映射）。用 `id` 编辑或搭配 `remove=true` 解散。给另一个效果传 `source` 对象，包含来源的 `effect` 和参数组 `id`，可复制该组 |
| `effect_node_apply_modules` | `effect` 为目标路径，`source` 为同合成的来源效果路径。可传 `revision`。返回按来源顺序分配的新参数组 ID。任一参数组冲突时不写入 |
| `effect_node_configuration` | 指定 `effect` 和 `group`。首次用 `action=create` 或 `declare` 并提供 `key`。已有类型时省略 `key`，用 `create` 创建来源或 `connect` 连接包含 `layer` 和 `id` 的 `source`。`disconnect` 恢复原动画，`recover` 保留手改表达式，`clear` 移除已断开的输入类型 |
| `effect_node_configuration_source` | 指定 `layer` 和来源 `id`。传 `name` 修改实例名，或传 `unpack=true` 将已断开且未封装的来源拆为控制器。两个配置命令均可传 `revision` |
| `node_graph_layer_input` | 对 `effect` 的 `input` 传 `layer` 选择同合成素材，传 `disconnect=true` 清空。不能覆盖表达式和关键帧 |
| `node_graph_texture_sequence` | 传 `comp`、`name` 和依次排列的 `layers`。选择 2 至 512 个不同的同规格图层。返回新预合成 `comp` 和同一主合成内的辅助图层 `layer`。再用 `node_graph_layer_input` 接线 |
| `effect_node_connect` | 指定 `effect` 和 `input`。省略 `source` 会按端口新建控制器，提供同层控制器路径可复用 |
| `effect_node_disconnect` | 断开指定输入。只在原表达式已被改动时用 `forget=true` 放弃绑定记录 |
| `node_graph_bind`、`node_graph_unbind` | 为公开输入建立或移除直读连接。来源是图层属性或控制器，WGSL 使用 `node_graph_apply` 返回的参数表 |
| `node_graph_set_mode` | 指定宿主 `effect`、`input` 和 `mode`，在 `direct` 与 `offset` 之间切换同层数值控制 |
| `node_graph_check_input` | 读取 `target` 前后效果，按 `source` 和 `match_name` 检查路径和类型。精确复核时带上此前的 `source_id` 与 `target_id`，避免同名替换。`ready` 只说明结构和开关检查结果 |
| `node_graph_route_image` | 在同层设置前后关系。顺序需要改变时核对当前栈，再传 `confirmed_order` |
| `node_graph_canvas` | 传 `comp` 读取布局，传入 `state` 更新。可提供 `revision` 拒绝覆盖期间发生的新改动 |

用当前实例返回的参数 ID。`connectable` 表示能否绑定值控制器，`offset` 表示可用零偏移控制。图层选择由 `node_graph_layer_input` 单独校验。连接返回的控制器通过 `param:0001` 编辑，数值使用宿主原始单位。

用 Python 3.11 或更高版本和 Pillow 运行[示例与回归检查](../tests/effect_nodes.py)。`--out` 选择尚不存在的目录。

```powershell
python tests/effect_nodes.py --enhanced ./bae.exe --out ./effect-node-check
python tests/effect_controls.py --enhanced ./bae.exe --out ./effect-control-check
python tests/aep_project_depth.py --enhanced ./bae.exe --project ./effect-control-check/Color-Controls.bae --out ./depth-check
python tests/menu_exchange.py --enhanced ./bae.exe --out ./menu-exchange-check
python tests/node_canvas.py --enhanced ./bae.exe --out ./canvas-check
python tests/effect_modules.py --enhanced ./bae.exe --out ./modules-check
python tests/module_sets.py --enhanced ./bae.exe --out ./module-sets-check
python tests/configuration_ports.py --enhanced ./bae.exe --out ./configuration-check
python tests/texture_sequence.py --enhanced ./bae.exe --out ./sequence-check
python tests/effect_tint.py --enhanced ./bae.exe --out ./tint-check
python tests/node_glow.py --enhanced ./bae.exe --out ./glow-check
python tests/graph_resolution.py --enhanced ./bae.exe --out ./resolution-check
```

第一个示例 `EffectNodes.bae` 演示发射率和速度偏移。[第二个脚本](../tests/effect_controls.py)生成 `Color-Controls.bae`，演示颜色、开关和粒子类型。拖到第 10、36、58 帧查看星芒、球体和柔光点。两个脚本都生成普通 AEP 和直接关键帧对照。AE 实现与验收进度见[实现记录](aex/effects.md#8-颜色开关和菜单控制)。

[位深测试](../tests/aep_project_depth.py)从 `Color-Controls.bae` 另存测试副本，核对默认精度、显式 8、16、32 位和只修改其他项目设置时的 AEP 文件头与重开结果。两端对照时先确认[工程位深](aex/effects.md#9-普通-aep-的工程位深)相同。

[菜单交换脚本](../tests/menu_exchange.py)生成 `Menu-Exchange.aep`，在 BAE 中重开文件，检查实际写入的控件、有效的菜单编号以及无效值回退。

[混合画布脚本](../tests/node_canvas.py)使用同一组粒子和滤镜参数生成直接关键帧对照、双层工程及发射历史测试。对照步骤见[双端验收](aex/canvas.md#11-复制图层时的强度与图像输入)。

[透明度脚本](../tests/effect_tint.py)直接读取导出 PNG 的 Alpha 通道，按着色公式独立计算六组预期 RGB。可用 `--ae-references` 指向已有的 `EdgeA`、`Edge0` 和 `Edge1` 参考图目录。脚本先核对旁路的预乘方式，再分别统计[透明度、预乘颜色与黑白底合成差异](aex/canvas.md#104-分开核对直通颜色透明度与合成结果)。

[辉光脚本](../tests/node_glow.py)从三个色点检查透明边缘、邻域采样和零增益，随后生成双层工程，检查单路断线、撤销、重开与直接打键的对照帧。见[双端验收记录](aex/images.md#6-双层星尘辉光)。

[分辨率脚本](../tests/graph_resolution.py)在四档预览尺寸下比较同一张小亮点图，包含旁路、调色、辉光、串联和局部裁切。参见[降采样对照](aex/images.md#7-低分辨率下的图像输入)。
