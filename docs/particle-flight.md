# 停发后继续飞行

199.1 交付图核心源码、桌面适配增量和[可编辑样例](../examples/particle-flight.baegraph)。图格式为 12。以下是使用方法和独立验证预期，开发侧未构建、运行或验收。

## 打开和修改

1. 使用已合入本次增量的增强版桌面副本。在图像节点菜单选择「停发后继续飞行」，或用「打开节点图」载入 `examples/particle-flight.baegraph`。在 960×540、24 fps、起始时间 0 的图层上查看，时长至少 56 帧。独立监视器沿用 30 fps 显示，按本地秒 `f/24` 定位。不要直接用其显示帧号代替模拟步。
2. 预览 `path.instances` 查看随时间移动的波形布局，再预览 `emit.instances` 或最终输出。只有 `emit → draw → output` 一路绘制，源路径不会叠到成图上。预览 `field.field` 可查看出生场。
3. 选中数值节点编辑常量。`densify_at`、`move_at` 用秒，`jump` 用圈。将 `jump` 从 0.25 改为 0，对照同一帧中 0–10 号和 11–15 号。`stop` 从 19 改为 18 可去掉最后一批，改回 19 恢复。将 `gain` 改成 0 或断开 `field → emit.birth_field` 可去掉出生场增量。断线属于编辑全图，会重算所有出生历史。
4. 合法图可以另存 `.baegraph`，应用到图层后另存工程副本。对照图源、重开图文件和重开工程三条路径。修改只保存接线与数值，出生表由读图重新构造。无效草稿先恢复连接或数值再应用。悬停最终输出预览可查看错误，若显示「上一有效帧」，那幅图不属于当前草稿。

## 单一新增入口

`particle_emit` 接 `layout:Instances`、`shape:Shape`、可断开的 `birth_field:Field`，输出 `instances:Instances`。前两者分别直连原有 `instance_curve` 与 `shape_arrow`。后接原实例绘制，或先接既有实例外观变换。源形状限定为箭头。路径输入不接受另一发射源、网格或外观变换后的实例。

| 图上参数 | 默认值与约束 |
| --- | --- |
| `first_frame`、`interval_frames`、`stop_frame` | 0、6、19。以步为单位，`first_frame ≤ f < stop_frame` 且与首帧的差是间隔的整数倍才发射。间隔须为正。停发不晚于首发时为空图 |
| `life_frames`、`capacity`、`step_rate` | 36、16、24。寿命为正，容量 1–16，步率固定 24。帧参数为 0–1,000,000 内的整数 |
| `speed`、`speed_gain`、`acceleration` | 60、120 px/s，向下 240 px/s²。前两项为标量，后一项为二维向量。按图常量设置，无阻力 |

这些设置可连接常量，断开使用表中默认值。波形布局的数量、偏移必须显式连接。其余四个布局输入继承旧波形节点的默认值。路径历史支持标量常量、本地时间（秒）、加减乘除、最小、最大、向下取整和限幅。沿用原有数量取整限制 1–28，容量检查在其后执行。首片不读取宿主动画参数、当前帧编号、任意着色器或外部图像来代替出生历史。静态出生场允许通过 `as_field` 使用坐标、分辨率、常量、二维拆合与数学运算。未接为零。

样例路径使用既有变形前弧长和变形后弦方向，倍率 0.55、波幅 25 像素、行进 0.25 圈/秒、逐实例延迟 2 帧。`copies = 3 + 2 × floor(min(t / 0.5, 1))`，`offset = 0.25 × floor(min(t / 0.75, 1))`。`t` 为非负本地秒。路径延迟按 24 步/秒折算。以出生中心在原图像素空间读 `w = clamp(1 − distance(p, (360,255))/360, 0, 1)`。初速为切向单位向量乘 `(60 + 120w)`。不再次按当前位置赋速。

每次编译从首发重建有限脉冲表，记录源节点、出生步、来源序号、布局六参数、递增编号、最低空槽和代次。每源累计最多 256 颗，首代为 0。按槽升序绘制。每次请求用 `n = floor(24t) − birth_frame`，按出生步的布局恢复 `p0` 和 `v0`。`p = p0 + nv0/24 + n(n+1)a/1152`，`v = v0 + na/24`。速度为零时沿用上一非零方向，始终为零则取出生切向。`0 ≤ n ≤ life` 占槽，基础透明度为 `1 − n/life`。末龄不绘制，下一步才释放。连续移动的轨迹由公式求出，图中没有逐帧位置表。

## 桌面接入和来源

来源为方案 196.1 [第 6 节](aex/particles.md)、增强版基底 `4018234` 的 `field-curve.baegraph` 所用波形路径、`field-shapes.baegraph` 所用箭头及 `as_field` 和原实例绘制。样例时间图和距离场为本片新接线。第 6.6 节线段例的坐标不可用作波形锚点。

桌面交付副本已经合入，无须重复应用。另建副本时只对空白的 `34b2fdc631f15469d34098461787b00bc1e601e0` 工作树执行以下两条，`$base` 指向 200.1 包，`$release` 指向 199.1 包，`$desktop` 指向新副本。

```powershell
git -C $desktop apply --index --whitespace=nowarn "$base/desktop-0.2.17.patch"
git -C $desktop apply --index --whitespace=nowarn "$release/particle-flight-199.1.patch"
```

若只用本仓库源码，执行第一条后改用下列方式代替第二条。`$core` 为本次增强版源码根目录。两个安装方法互斥。

```powershell
git -C $desktop apply --index --whitespace=nowarn "$core/integration/particle-flight-ui.patch"
foreach ($file in @('src/lib.rs','src/ports.rs','src/instances.rs','src/wgsl.rs','src/emission.rs','src/emission.wgsl','examples/particle-flight.baegraph','examples/emission_schedule.rs')) {
    Copy-Item -LiteralPath (Join-Path $core $file) -Destination (Join-Path "$desktop/vendor/bae-graph-core" $file)
}
```

200.1 固定补丁 SHA-256 为 `f73e736d2d2718d9e9b39e61c39ab9a394f8cc060df2fcf1ce9bd297982af3ab`。保留该基线的权限和命令表风险，详见[桌面集成记录](../integration/README.md)。使用独立构建输出和空白 `BAE_HOME`，不要覆盖现有安装。

## 交独立组的判据

在图核心根目录可用以下入口读取实际编译计划。它列出开关、活动槽、代次、编号、出生参数、年龄及基础透明度。画面、朝向和位置另取桌面实际渲染核对。

```powershell
cargo run --locked --example emission_schedule -- examples/particle-flight.baegraph 0 6 12 17 18 19 24 36 37 48 54 55 24
```

| 检查 | 预期 |
| --- | --- |
| 0、6、12、18 | 各新增 3、3、5、5，编号分别为 0–2、3–5、6–10、11–15。第 18 帧只有最后五颗取新偏移，先前十一颗不重新排布。用 `jump=0` 对照同一编号的中心，不要求与其他粒子重叠处的像素不变 |
| 19、24 | 发射关闭，仍有 16 颗。比较 18、19、24 的同代位置与速度，不出现第 16 号。另设 `stop=25`、`interval=12` 与 `stop=19`、`interval=12` 对照，只有前者在 24 新增一批 |
| 36、37、54、55 | 占槽依次为 16、13、5、0。第 36 帧 13 颗基础透明度大于零，第 54 帧最后五颗透明。占槽与落在画布内的可见轮廓分别统计 |
| 直达、回跳和保存 | 顺播、直达、0→24→48→24、重开、改值撤销和重做恢复后，比同帧出生记录及同后端同条件逐通道 RGBA。另看 17.99、18、18.99、19 的取整边界 |
| 缺线与缺历史 | 分别断开 `layout`、`shape`、路径数量或偏移，预期 `MissingInput` 指向实际缺口。将 `seconds` 节点的 `kind` 改为 `frame_index`，预期 `MissingHistory at emit.layout.copies frame=0`。时变出生场报 `MissingHistory`，不回退到当前输入 |
| 容量与恢复 | `capacity=15` 拒绝整图，预期 `CapacityExceeded at emit.capacity frame=18 pid=15 limit=15`。改回 16 应恢复。`life=5` 可观察第 6 帧起槽 0 换代，旧代不残留 |
| 旧图 | 第 10 版 `field-curve` 和第 11 版 `field-shapes` 按同序 0、42、96、回跳 42 与 200.1 比较。旧图不自动升级，新增发射器才要求格式 12。旧读取器应拒绝新图 |

本组未实测桌面编译、着色器校验、显卡性能、全尺寸与降采样、时间精度、透明底、撤销重开或旧图。尤其要记录长日程的着色器大小、浮点步边界、轮廓遮挡及画外粒子。未交付通用宿主历史、持续场、阻力、任意路径、图像合成、插件或原生工程导出。旧插件导出器沿用实例图拒绝策略。
