# 实例与独立遮罩

224.1 提供第 14 版图核心、[可编辑样例](../examples/instance-mask.baegraph)和桌面增量。基底为增强版 `b3ced6e`。设计依据为事项 185、188 e1063 的 P1 和 [196.1 第 6.5 节](aex/particles.md#65-求解缓存与图像边界)。下文是独立验证预期，尚无本版实测结果。

## 操作

1. 在独立桌面副本中选择图像节点菜单的「实例与独立遮罩」，或打开 `examples/instance-mask.baegraph`。使用透明底、800×510 图层、全分辨率，关闭其他效果。需要核对数值时取图层原帧，不采集界面棋盘格。
2. 预览 `draw.color` 看未裁剪的网格，预览 `coverage.value` 看左中右三档灰度，再看 `clip.color` 和最终输出。`draw` 用既有网格、着色和不透明度变换。实例不透明度 `opacity` 为 0.25。独立分支拆出 `uv.x`，计算 `floor(3×x)×0.5`，覆盖率依次为 0、0.5、1。没有发射器、线段、历史输入或外部素材。
3. 保持 `opacity` 不动，仅改 `strength` 为 0、0.5、1、2。恢复 1，再把 `opacity` 改成 0.5。观察三档覆盖不变、绘制层 Alpha 改变。分别撤销、重做、恢复默认，另存图与工程副本并重开。
4. 新接线时从「颜色处理」添加「应用遮罩」。把绘制颜色接 `color`，独立权重接 `mask`。例如使用已有环形遮罩的 `mask:Float`，或将独立的宿主图像 `image → sample_image → split_color.a` 作为覆盖。上游采样坐标必须显式提供。未新增外部图层绑定。替换来源时移除不再使用的孤立节点。

## 端口和表示

| 端口 | 类型 | 行为 |
| --- | --- | --- |
| 输入 `color` | `Color` | 必接，图内直通色。可接普通颜色或 `instance_render.color` |
| 输入 `mask` | `Float` | 必接，逐像素独立覆盖，建议 0–1。不能直接接 `Field`、`Instances`、`Image`、`Color` |
| 输入 `strength` | `Float` | 可选，缺线合成常量 1。0 使结果透明。需要旁路时直连原颜色，或将遮罩、强度均设为 1 |
| 输出 `color` | `Color` | `(r,g,b,A×m)`，`m=clamp(mask×strength,0,1)`。先乘再限幅，两个负值相乘也按乘积处理 |

`src/instances.wgsl` 的网格绘制将几何覆盖计入 Alpha。`src/instances.rs` 的路径绘制在内部按顺序累积预乘颜色，返回前恢复直通表示。两者均只消费一次现有 `instance_render` 输出。遮罩不改直通 RGB，也不再乘源 Alpha。即使直通零 Alpha 的 RGB 非零，最终预乘像素也应是透明黑。

监视器 `graph_output` 在出口预乘。桌面 `image_graph.wgsl` 按项目色域转换后交 `output`。下表按图内数值、同色域预乘、量化前列出，开启线性工作空间时应先转换直通 RGB 再乘最终 Alpha。没有将 sRGB 数值当作线性光的叠加或发光运算。遮罩不改变实例状态、形状、绘制顺序或采样范围。

## 原帧核对

坐标为左上起零的像素索引，采样中心为 `(x+0.5,y+0.5)`。固定 `y=51`，选三格，其几何中心横坐标是 40、360、680，半宽 22.5 像素。网格填色为 `(1,0.5,0)`，原始不透明度 0.25。边缘按几何覆盖 0.5 列理论值。下表中括号表示预乘 RGBA。

| 区域 | 左区 0 | 中区 0.5 | 右区 1 |
| --- | --- | --- | --- |
| 内部 x=40、360、680 | `(0,0,0,0)` | `(0.125,0.0625,0,0.125)` | `(0.25,0.125,0,0.25)` |
| 半覆盖 x=62、382、702 | `(0,0,0,0)` | `(0.0625,0.03125,0,0.0625)` | `(0.125,0.0625,0,0.125)` |
| 透明间隙 x=70、390、710 | `(0,0,0,0)` | `(0,0,0,0)` | `(0,0,0,0)` |

- 对照 `draw.color` 的未遮罩 Alpha，内部为 0.25，半覆盖处为 0.125。在同一格内比较 x=266、267 和 x=532、533。前一对跨 0→0.5，后一对跨 0.5→1。若一格内没有变化，应排查是否误用实例中心采样。
- 中区内部对应 188 的 P1 遮罩后前景。若 Alpha 还是 0.25 或变成 0.03125，分别排查漏乘与重复使用不透明度。仅凭正确像素无法排除权重被折进不透明度，应另查两个独立端口和保存后的连接。
- 强度 0.5 时中、右两区内部 Alpha 分别为 0.0625、0.125。强度 2 时均为 0.25。`increment=−0.5`、强度 1 时全透明。`increment=2`、强度 0.25 时中区权重为 0.5，可识别提前截断。
- 单独监视器的参考尺寸为 960×540，不能直接照搬这组半像素坐标。原帧要分清直通读回与预乘读回。独立组记录实际分辨率、像素中心、色域、精度和量化方式，边缘差异保留原帧与通道。

## 错误与兼容

在独立副本中逐项编辑。通过界面无法建立的非法连接可用手改图副本送入 `checked_program`。检查最终输出或该节点分支。单独预览上游合法分支不检查下游；最后一次有效画面不能算本次成功。

| 动作 | 核心预期 |
| --- | --- |
| 断开 `clip.color` 或 `clip.mask` | `MissingInput` 指向对应端口。不默认使用源 Alpha 或不透明度 |
| 断开 `strength` 并删除孤立常量 | 默认强度 1，与原样例一致。仅断线留下无消费者的普通数值节点时仍受原图孤立节点规则约束 |
| `field.field` 或 `draw.color` 直接接 `clip.mask`，或接不存在的源端口 | `InvalidInput at clip.mask`，应为 `Float`。同一输入多线报 `DuplicateInput` |
| 把 `opacity.value` 接入遮罩或强度，或把 `draw.color` 拆出的 `a` 接回遮罩 | 移除被替换的孤立输入后，应报 `DependentMask` 指向实际端口。经普通算式转接仍会追溯。独立副本的同值常量不应因数值相等被拒 |
| 修改版本号、输入非法图或非有限常量 | 拒绝。沿用原有图校验，保留原件。恢复合法副本后再应用 |

依赖检查按可见接线追溯源分支的 `instance_opacity.opacity`、`combine_color.a` 和源分支颜色拆出的 Alpha。它会保守地检查上游依赖，不分析自定义着色器内部公式，也无法证明两份独立表达式在数学上是否等价。请使用有限数值。任意着色器内部产生的非有限值没有新增运行时诊断。

第 14 版新增操作 `apply_mask`，节点版本 1。旧读取器不支持新图，低报图版本也不能启用本节点。旧图不插入遮罩，原接口和缺省值不变。独立组应比对静态网格、椭圆、波形及已有采样图的打开、编辑、保存、重开和同序原帧。新图另核 0→42→96→42、断线恢复、改强度撤销重做、图文件与工程重开，保存前后逐一核对端口、连接和同后端同帧 RGBA。第 12、13 版作为兼容项单列，样例不依赖其验证结果。

## 桌面接入

在独立原版 `34b2fdc631f15469d34098461787b00bc1e601e0` 副本中逐步应用。`$desktop` 指向该副本，四个目录变量依次指向 200.1、199.1、211.1、224.1。已具备 211.1 的独立副本只需最后一步。不在在验现场操作。

```powershell
git -C $desktop apply --index --whitespace=nowarn "$base/desktop-0.2.17.patch"
git -C $desktop apply --index --whitespace=nowarn "$flight/particle-flight-199.1.patch"
git -C $desktop apply --index --whitespace=nowarn "$segment/open-segment-211.1.patch"
git -C $desktop apply --index --whitespace=nowarn "$mask/apply-mask-224.1.patch"
```

211.1 补丁 SHA-256 为 `816fa1dfe3bd4d52301cde5500b903723953d331ac2555539d43e34a11698493`。前两项来源见[线段接入说明](open-segment.md)。本次增量包含桌面菜单、端口提示与 `vendor/bae-graph-core` 增量。若只有本次源码包，用下列操作替代最后一步，`$core` 指向解压后的增强版根目录。

```powershell
git -C $desktop apply --index --whitespace=nowarn "$core/integration/apply-mask-ui.patch"
foreach ($file in @('src/lib.rs','src/mask.rs','src/ports.rs','src/wgsl.rs','src/plugin.rs','examples/instance-mask.baegraph')) {
    Copy-Item -LiteralPath (Join-Path $core $file) -Destination (Join-Path "$desktop/vendor/bae-graph-core" $file)
}
```

未应用或编译桌面增量，未启动宿主，未实测着色器、界面、诊断、回跳、图层输入、重开、旧图或双端像素。插件方案见[图像节点第 8 节](aex/images.md#8-应用遮罩)，普通插件导出明确拒绝。未增加新绘制器、发光、通用混合或独立第二层纹理绑定。
