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
| 图层、蒙版等引用 | 点方形标记旁的参数，在原生控件里选取 | 不接数值线 |

方形标记也可能表示参数受保护。已有表达式即使被停用也不会被覆盖。手动改写连接生成的表达式后，选择「移除记录」可保留手写内容。

## 保存与交换

`.bae` 工程保留布局、封装、端口顺序、连接和关键帧。复制整个图层后，副本使用自己的控制器。明确取自其他图层的属性仍指向原来源。[滤镜源文件](../examples/effect-tint.baegraph)可单独编辑，完整的宿主连接保存在工程里。

普通 AEP 通过内置表达式控制传递动画。节点创建的菜单在导出副本里用滑块表示，按原菜单从 1 开始的编号选择。输入小数、越界值或分隔项编号时，目标读取当前帧的原动画。未改过位深的 BAE 工程按默认 16 位导出，手动选过的位深保留。请保留 `.bae` 源工程，以便继续编辑菜单和接线。

[菜单](https://github.com/Yukk1o/BAE-Enhanced/discussions/3#discussioncomment-20922979)和[颜色与开关](https://github.com/Yukk1o/BAE-Enhanced/discussions/3#discussioncomment-20923604)普通 AEP 示例已在 After Effects 26.0 实测，打开时无须加载增强插件。比较画面时先核对两份工程的位深。混合画布和 WGSL 实时渲染尚未在 AE 验证。

第三方效果需要自行安装与授权。Mir 已在 BAE 验证数值联动。Particular 与这套混合画布的联动未验证。

## 通过 MCP 操作

| 工具 | 用法 |
| --- | --- |
| `effect_node_describe` | 传入 `effect` 实例路径，读取参数 ID、分组、类型、可用性和同层控制源 |
| `effect_node_inputs` | 给 `effect` 传入有序的 `inputs` ID 列表。清空列表可移除已断线的节点接口 |
| `effect_node_connect` | 指定 `effect` 和 `input`。省略 `source` 会按端口新建控制器，提供同层控制器路径可复用 |
| `effect_node_disconnect` | 断开指定输入。只在原表达式已被改动时用 `forget=true` 放弃绑定记录 |
| `node_graph_bind`、`node_graph_unbind` | 为公开输入建立或移除直读连接。来源是图层属性或控制器，WGSL 使用 `node_graph_apply` 返回的参数表 |
| `node_graph_set_mode` | 指定宿主 `effect`、`input` 和 `mode`，在 `direct` 与 `offset` 之间切换同层数值控制 |
| `node_graph_check_input` | 读取 `target` 前后效果，按 `source` 和 `match_name` 检查路径和类型。精确复核时带上此前的 `source_id` 与 `target_id`，避免同名替换。`ready` 只说明结构和开关检查结果 |
| `node_graph_route_image` | 在同层设置前后关系。顺序需要改变时核对当前栈，再传 `confirmed_order` |
| `node_graph_canvas` | 传 `comp` 读取布局，传入 `state` 更新。可提供 `revision` 拒绝覆盖期间发生的新改动 |

用当前实例返回的参数 ID。`connectable` 表示能否新接线，`offset` 表示可用零偏移控制。连接返回的控制器通过 `param:0001` 编辑，数值使用宿主原始单位。

用 Python 3.11 或更高版本和 Pillow 运行[示例与回归检查](../tests/effect_nodes.py)。`--out` 选择尚不存在的目录。

```powershell
python tests/effect_nodes.py --enhanced ./bae.exe --out ./effect-node-check
python tests/effect_controls.py --enhanced ./bae.exe --out ./effect-control-check
python tests/aep_project_depth.py --enhanced ./bae.exe --project ./effect-control-check/Color-Controls.bae --out ./depth-check
python tests/menu_exchange.py --enhanced ./bae.exe --out ./menu-exchange-check
python tests/node_canvas.py --enhanced ./bae.exe --out ./canvas-check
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
