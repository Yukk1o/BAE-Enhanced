# 降采样和非整格画面

打开 `Sampling.bae`，在项目面板选择 `Grid 960x540-motion`。选中 `Field` 层，打开「窗口 → 节点图」，点「从图层载入」。切换预览区右上角的「完整」「1/2」「1/4」，在第 0、24、48 帧之间切换，再回到第 24 帧。`motion` 为黑底动画，`white` 增加白色底层，`fit` 用满场和大矩形检查旋转安全边距。节点监视器显示选定效果，白底合成需在合成面板查看。

## 两种操作的区别

一张 960 × 540 的图以四分之一预览时仍按 960 × 540 计算 50 个格心。将画面改为 240 × 135，半径仍为 330 原图像素，覆盖的实例就会更多。打开 `Grid 240x135-motion` 和 `Grid 480x270-motion` 可以直接比较。`Grid 965x545-motion`、`Grid 963x543-motion` 可检查无法整除的画面。

格心按 `(列 + 0.5) × 原宽 / 10` 和 `(行 + 0.5) × 原高 / 5` 计算，行列从 0 开始。只在分配纹理时向上取整。旋转后包围盒的安全边距按原图像素计算，覆盖率按渲染像素计算。此规则保留单格限制，不允许跨格遮挡。

## 可复跑步骤

沿用增强版图核心和独立桌面快照。先按 `integration/README.md` 重建桌面，令 `$exe` 指向新可执行文件，`$manual` 指向上一轮原始 `Manual.bae`，`$out` 指向新的绝对输出目录。需要 Python 3、NumPy、Pillow 和支持本机渲染的 GPU。运行目录为增强版仓库根目录。

```powershell
$desktop = (Resolve-Path 'target/native/desktop').Path
$patch = (Resolve-Path 'integration/desktop-sampling-test.patch').Path
git -C $desktop apply --check $patch
if ($LASTEXITCODE) { throw '请核对已应用的补丁，测试补丁只需应用一次' }
git -C $desktop apply $patch
if ($LASTEXITCODE) { throw '未应用监视器测试补丁' }
$env:BAE_REQUIRE_GPU = '1'
$env:BAE_INSTANCE_SAMPLES = (New-Item -ItemType Directory -Path "$out/gpu").FullName
Push-Location -LiteralPath $desktop
try {
    cargo test --locked -p bae-ui-motion --lib instance_sampling_across_monitor_resolutions -- --test-threads=1
    if ($LASTEXITCODE) { throw '监视器测试失败' }
} finally { Pop-Location }
python -B tests/instance_sampling.py --enhanced $exe --manual $manual --out "$out/host"
python -B tests/instance_touch.py --enhanced $exe --captured "$out/host" --out "$out/touch"
python -B tests/instance_sampling_reference.py --host "$out/host" --gpu "$out/gpu" --out "$out/check" --strict
```

`instance_sampling.py` 通过工程接口写动画、保存和重开。`instance_touch.py` 保持指定格的采样权重并移除邻格影响，另建无节点纯白合成核对外缘。`instance_sampling_reference.py` 使用独立的双精度几何计算，按格心采样后投影四角，反算每个像素的局部坐标。每格只取本格图元，参考保留当前产品的单像素线性抗锯齿规则，未按无限分辨率图像积分。

## 两条读取路径

监视器测试通过 `Preview::for_layer`、`Gpu::draw` 和 GPU 纹理回读取得预乘 RGBA，提供和关键帧相同的参数值。工程路径由 `render_frame` 实际求值图层动画，返回合成后的 PNG。后一条路径先把目标宽高四舍五入，取满足目标尺寸的最大整数降采样因子，再做面积缩放。两种路径应分别与各自的参考比较。

| 原图 | 倍率 | 监视器纹理 | 工程先渲染 | 工程 PNG |
| --- | --- | --- | --- | --- |
| 960 × 540 | 1/2 | 480 × 270 | 480 × 270 | 480 × 270 |
| 960 × 540 | 1/4 | 240 × 135 | 240 × 135 | 240 × 135 |
| 965 × 545 | 1/2 | 483 × 273 | 965 × 545 | 483 × 273 |
| 965 × 545 | 1/4 | 242 × 137 | 242 × 137 | 241 × 136 |
| 963 × 543 | 1/2 | 482 × 272 | 963 × 543 | 482 × 272 |
| 963 × 543 | 1/4 | 241 × 136 | 321 × 181 | 241 × 136 |

原始纹理允许 1 个 8 位色阶的浮点与量化误差。工程截图考虑额外合成和面积缩放，允许 2 色阶。黑白底相减反推 Alpha 时两次量化和参考取整合计允许 3 色阶。部分覆盖的纯白底像素只核对 RGB，Alpha 由原始纹理另验。回跳和同版本重开要求逐字节一致。
