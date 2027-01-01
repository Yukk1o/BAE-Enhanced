# 闭合路径与三场实例

运行 `打开三场实例.cmd`，选择合成 `FieldSchool` 的 `School` 层，打开「窗口 → 节点图」，点「从图层载入」。也可在模板菜单选择「闭合路径与三场实例」。图层效果参数控制实际合成，修改节点图后点「应用更改」。工程只需一个实例图层，无需展开成 16 组关键帧。请使用随包的增强版程序，旧版不识别第 9 版节点。

## 先试这几处

1. 在第 42 帧，把「数量」从 16 改成 7、28 再还原。把「偏移」调到 0.25，图元会沿闭合路径前进四分之一圈。把「速度」改成负值可反向移动，图元仍沿路径正向切线定向。
2. 调整圆形场「中心」或「半径」，观察图元整体缩放和变色。把噪声种子从 7 改成 18，观察相对于切线的转角。调相位或逐个延迟只改变透明度。
3. 拔掉「实例朝向」的场线，图元应恢复切向，大小、颜色和透明度保留。拔掉「实例不透明度」的场线，恢复上游透明度。缩放和着色可以各自拔线。用撤销恢复，或打开同目录对应的 `*-Off.bae` 工程对照。
4. `Overlap.bae` 采用 0.075 倍路径和 48 像素聚焦半径。选 `FieldSchool` 或 `WhiteSchool` 合成，在第 42 帧放大画面中央，看重叠与半透明边缘。序号大的图元覆盖在序号小的图元上，只有画布边缘会裁去画外部分。

## 从 Only Nodes 到增强版

原件为 `FieldSchool/Fields.msgraph` 和同目录 `Fields.msfx`。对照了原图 8 组连线和包内 `shaders/graph.wgsl`。下表用节点 ID 标明实际连接，控制端口的稳定数字编号随工程采样保存在 `验证/实渲/capture.json` 的 `controls`。

| Only Nodes | 增强版连接 | 算法和默认值 |
| --- | --- | --- |
| `line → wave → grid` | `route → path.instances` | 以全图中心为原点，理想椭圆半轴 485、210 原图像素，`radius_scale` 同比缩放。`copies` 取整限制 1–28，默认 16。`offset` 以圈为单位，`speed` 默认每秒 0.25 圈。 |
| `list.shape` | `path` 内置单一有向图元 | 60 × 24 像素，尖端朝向路径正切线。第 0 号从顶部开始，顺时针，按 `i/N` 等弧长分布，不重复末端。 |
| `focus.field → size.field` | `coords + size → radial.weight → field.field → scale.field、tint.field` | 距离为完整图层像素距离，焦点 `(0.76,0.32)`，半径 640。权重为 `1−smoothstep(0,半径,距离)`。缩放为 `1+0.46w`，颜色向 `(1,0.13,0.42)` 插值，目标色 Alpha 控制混合强度。 |
| `noise.field → tilt.field` | `jitter → noise.field → rotate.field` | 按当前中心两轴同除完整画面高度后乘 3.5，种子 7，水平速度 0。八方向梯度噪声经五次平滑插值映射到 0–1。切向角加 `32° × 权重`。 |
| `pulse.field → pulse_fx.field` | `timing → pulse.field → opacity.field` | `w = 0.5 + 0.5 sin(2π × 0.5 × (秒 − 序号 × 0.125) + 相位弧度)`。相位控件按度，默认 0。不透明度乘 `1−0.7w`。 |
| `size → tilt → pulse_fx → render` | `path → scale → tint → rotate → opacity → draw → output` | 影响器仅修改对应属性。`settings` 分别提供倍率、目标色、角度、不透明度。图元按稳定序号从小到大做预乘 Alpha 合成，不使用网格归属裁切。 |

## 容易混淆的差异

- 测试组重新编译 Only Nodes 原件，单独拔 `size.field`、`tilt.field` 或 `pulse_fx.field` 均报 `MissingInput`。增强版允许拔线，未连接时按零权重直传，断开的场节点和动画保留。
- 1280 × 672、16 槽、第 0 帧、路径变形高度为 0 时，原件按变形前弧长布点，再取变形后的局部弦方向。测试组提供的零基槽 2 预期为 `(920.10, 164.55)`、`16.71°`。增强版用理想椭圆解析切线，对应参考值为 `(920.07, 164.55)`、`17.03°`。接入噪声后约为 `29.95°`。对照切向请看 `Rotate-Off.bae`。
- 原件路径的逐实例延迟按帧计，每个索引的位移差为 `delay × speed / fps`，速度为 0 时不会错开。增强版没有路径延迟控件，实例一起行进。波浪场的 `0.125` 是每个索引延迟的秒数，只影响不透明度。
- 第 42 帧比第 0 帧前进 7 个槽位。断开波浪场后，同形图元互换位置，整圈外观几乎不变。对照第 19 帧可看到槽位之间的运动。
- 24 fps 下，第 0、4 号应在第 12、24 帧分别达到最低不透明度 0.3。48 帧是独立波浪的周期。这个原件结论不能推断原图全画面循环。增强版默认椭圆一圈 96 帧，波浪两轮恰好 96 帧。改变速度、频率或噪声速度后不保证同一周期。
- Plus 组对原件的独立实测中，16 → 20 → 16 和四组回跳第 42 帧均为零差。速度 0.25、变形高度 25 时，第 0 与 96 帧在路径延迟为 0 时零差，延迟为 2 时有 138 个像素相差一个色阶。这是原件的整圈对照。增强版另按同一时刻回跳零差、不同时间整圈分列记录，槽位锚点按路径坐标计算，不能用单个笔画的质心代替。
- 原图有波浪形路径变形、逐个行进延迟、鱼形与圆点等多原型和背景。这里采用理想椭圆、零行进延迟、单一图元和透明背景。独立波浪场的逐个延迟正常生效。单看波浪场端口时横向显示前 16 个索引的权重。实际连线按实例序号采样。
- 旧网格仍限制在单格内。闭合路径不支持任意曲线编辑、跨层实例排序或多原型。普通 AEP 和原版 WGSL 插件不保留此实例图。AE 增强插件未验证。

## 复跑

在增强版仓库根目录运行，`$exe` 为新版 `bae.exe` 的绝对路径，`$old` 指向上一轮「实例降采样与非整格」交付目录，`$out` 使用不存在的新目录。需要 Python 3.11、NumPy、Pillow 和桌面 GPU。

```powershell
cargo test --locked --test field_school --test instances --test instance_transform --test wgsl_ports
python -B tests/field_school.py --enhanced $exe --out "$out/frames"
python -B tests/field_school_reference.py --captured "$out/frames" --out "$out/oracle"
python -B tests/field_school.py --enhanced $exe --grid $old --out "$out/grid"
```

仅复核现成图片时，在交付包的 `验证` 目录运行 `python -B 复跑/tests/field_school_reference.py --captured 实渲 --out 新的参考目录`。这一步不需要启动 BAE。
