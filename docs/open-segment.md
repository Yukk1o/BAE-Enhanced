# 开放线段布局与出生位置

211.1 是基于增强版 `5d6c2fb` 的第 13 版图源码。设计来源为事项 187 的 e1070 报告第 3 节、196.1 的端口方案和 199.1 的波形发射样例。下文列独立验证预期。开发侧没有应用桌面补丁、构建、运行样例或启动宿主。

## 如何打开

在接入本次增量的桌面副本中，使用 960×540 图层、24 帧/秒、从零开始、时长至少 56 帧。节点图菜单有以下两项，也可直接打开对应文件。监视器独立时间尺为 30 帧/秒，按本地秒 `f/24` 定位。

1. [开放线段布局](../examples/open-segment.baegraph) 只接 `path.instances → draw.instances → output`。先看两端和分布，再编辑 `start_x`、`end_x`、`offset`、`direction`。把 `extra` 设为 0 后可用 `initial_count` 单独控制所有帧的数量。要改成斜线，给 `line_end.y` 另接一个数值。没有发射器、出生场或历史依赖。
2. [线段发射与停发](../examples/segment-flight.baegraph) 中，右键预览 `path.instances` 查看当前布局，再看 `emit.instances` 和最终输出。`path` 只有一个，直接送入原 `particle_emit.layout`。`shape_arrow` 和静态距离场分别接 `shape` 和 `birth_field`。只绘制一次发射结果。把 `landing_y` 从 480 改至 300，同帧比较前十一颗与后五颗。把 `stop` 改为 18 可去掉最后一批，恢复 19 后再另存。
3. 分别保存图和工程副本，重开、撤销、重做、回跳。改动源图中的过去输入会重建受影响的出生记录。只在时间线上经过移位点时，旧粒子保持自己的出生输入。

## 接线和取样

现有 `instance_path` 为椭圆，`instance_curve` 和 `shaped_curve` 为闭合波形。它们把相位折回起点。开放线段要能区分两个端点，新增 `instance_segment`，沿用 `instances:Instances`、实例变换和箭头绘制，不增加发射器或通用路径资源类型。

| 输入 | 约定 |
| --- | --- |
| `start`、`end` | 必接 `Vec2`。完整图层逻辑像素，左上原点，向右、向下为正。出生历史接受二维常量或由可追溯标量组成的 `combine_vec2` |
| `copies` | 必接 `Float`。当前布局四舍五入，限制到 0–28。发射在脉冲步只接受 0–28 的整数，另受 16 个同时占用槽的限制 |
| `offset` | `Float`，默认 0。按有向段长度的比例偏移，超出后钳在最近端点，编号保留，可能重叠 |
| `direction` | `Float`，默认 1。负值把起终点互换，顺序与朝向同时反转，0 和正值正向 |

数量 0 时不绘制、不出生，1 时以中点为基准。数量 N≥2 时当前布局以 `i/(N−1)` 取样，出生以 `(i+0.5)/N` 取样。两者均在换向后加偏移并限制到 `[0,1]`。端点重合时所有编号仍落在该点，朝向固定向右。非退化时以逻辑像素向量求方向，发射后的箭头随速度转向。

第 13 版只为新增布局提高最低读取版本。原第 9–12 版图的端口、闭环、相位、取整和采样方式不变。旧读取器不能打开第 13 版图，不应改低版本号或静默切换到波形。第 13 版读取器拒绝低版本声明的线段节点。保留源图，向旧版本交付应另用旧图或成片。

## 独立组核对点

两张图共用的输入为 `(120,y) → (360,y)`。`f=floor(24t)`，第 18 帧前 `y=120+2f`，从第 18 帧起 `y=480`。第 12 帧前数量 3，之后 5。两张图均是图内时间运算，无逐帧坐标表。

| 条件 | 预期 |
| --- | --- |
| 独立布局 | 第 0 帧 x 为 120、240、360。第 12 帧起为 120、180、240、300、360。第 17 帧 y=154，第 18 帧全部到 480。数量 1、零偏移取 x=240。数量 3、偏移 0.25、正向时为 180、300、360，反向时为 300、180、120 |
| 发射 | 第 0、6 帧各生 3 颗，x 为 160、240、320，y 为 120、132。第 12、18 帧各生 5 颗，x 为 144、192、240、288、336，y 为 144、480。第 18 帧仅编号 11–15 生于新位置，第 0 号 y=191.25 |
| 运动 | 出生时 `w=max(0,1−距离(p,(300,240))/300)`，切向速度 `60+120w` 像素/秒，向下加速度 240 像素/秒²。第 19 帧停发。第 24 帧占用 16 槽，第 0 号约 `(266.243644342,245)`。末龄 36 透明但仍占槽，37 释放。区分在画面外、透明和已释放 |
| 历史与诊断 | 顺播、直达和 0→24→48→24、另存重开后比同帧出生输入与同后端原帧。断开必接口应报 `MissingInput`。将 `line_start` 的输入源改成不可追溯标量，例如把驱动 `start_x` 的常量节点整体替换为 `{"kind":"frame_index"}` 操作，发射应报 `MissingHistory at emit.layout.start frame=0`。容量 15 应报 `CapacityExceeded at emit.capacity frame=18 pid=15 limit=15`，恢复 16 后重建 |
| 边界与兼容 | 另查 0、1、重合、反向、偏移越界、非整数脉冲数量、0 出生的空表、斜线、奇数尺寸和降采样。第 9 版椭圆、第 10/11 版波形和第 12 版停发图按相同首画顺序比较。对照第 12 版出生表及同帧渲染，单列原有差异 |

新图沿用 199.1 的标量历史白名单、静态出生场和 24 步/秒。只取 187 的当前布局坐标与出生采场场景。当前布局未加外观缩放，未接第 21 帧关场门控，最后脉冲在第 18 帧。持续受力、阻力、检查点、合成和任意曲线均不在本片。插件路径见[场与布局](aex/fields.md#开放线段布局)和[粒子](aex/particles.md#69-开放线段出生布局)，通用插件导出仍拒绝实例图。

## 交给独立组的入口

图核心源码根目录的命令只列出生记录、端点、方向、未偏移的分格比例及占槽信息。位置、朝向、混合与子帧需另取实际画面。先验独立布局，再核对发射分支。若 206 发现历史或变长绘制问题，保留本片输入，分列首片差异。

```powershell
cargo run --locked --example emission_schedule -- examples/segment-flight.baegraph 0 6 12 17 18 19 24 36 37 48 54 55 24
```

桌面用独立的原版 `34b2fdc631f15469d34098461787b00bc1e601e0` 副本。`$base`、`$flight`、`$segment` 为 200.1、199.1、211.1 交付目录。每步成功后再继续。已有两份前置补丁的独立副本只应用最后一份。不要在原交付或其他会话的工作区应用。

```powershell
git -C $desktop apply --index --whitespace=nowarn "$base/desktop-0.2.17.patch"
git -C $desktop apply --index --whitespace=nowarn "$flight/particle-flight-199.1.patch"
git -C $desktop apply --index --whitespace=nowarn "$segment/open-segment-211.1.patch"
```

前置补丁 SHA-256 依次为 `f73e736d2d2718d9e9b39e61c39ab9a394f8cc060df2fcf1ce9bd297982af3ab` 和 `69381e020c8d596d7170372469299777bda393fb956752c7e9873920b2dc307e`。末份包含第 13 版核心增量和桌面菜单。若只有源码包，前两步后以如下操作代替最后一步，`$core` 为解压的本版增强版根目录。

```powershell
git -C $desktop apply --index --whitespace=nowarn "$core/integration/open-segment-ui.patch"
foreach ($file in @('src/lib.rs','src/ports.rs','src/instances.rs','src/wgsl.rs','src/emission.rs','src/segment.wgsl','examples/open-segment.baegraph','examples/segment-flight.baegraph','examples/emission_schedule.rs')) {
    Copy-Item -LiteralPath (Join-Path $core $file) -Destination (Join-Path "$desktop/vendor/bae-graph-core" $file)
}
```

未验证补丁应用、编译、着色器、菜单、宿主编辑、画面、回跳、重开、旧图、极长空发射区间的耗时和双端一致性。监视器与图层时基、浮点帧边界和重叠箭头需分别核对，不能按可见轮廓数推断槽数。
