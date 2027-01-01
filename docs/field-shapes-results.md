# 多原型列表验收记录

本机 Windows，增强版隔离构建，DX12，4070，安全模式。交付程序 SHA-256 为 `be43b136bcffd782d580b9d91b6e327cfdafe4872c177f69a06ae5f9d15699ea`，`FieldShapes.bae` 为 `82102b43746bcca6af3668281e5a092f9406d1e917913c5206febc3c596257a9`。上版参照为事项 58 的采样修正版 `b7eebb1aa426e2347518a4a582c13e1a420840683f70aaa163971b1ae3d40d52`。

## 结果

桌面实渲共 **144 项逐字节比较，全为零差**，逐项见 `实渲/capture.json`。另用打包程序独立重开主工程，0、42、96、回跳 42 四次与新建时均零差，见 `打包重开/delivery.json`。这些比较针对解码后的 RGBA，不使用误差阈值。归档 107 张实渲与基准图，其中 4 张来自事项 70。

| 验收点 | 实测与证据 |
|---|---|
| B1 旧直连 | 同一份 v10 `FieldCurve.bae`，修正版与新程序按 0/24/48/24 和 0/42/96/42 同序比较，全部零差。 |
| B2 两口同箭头 | `Same` 的 A 和 B 都接同一个箭头。`Same`、`Direct` 分别与旧直连按两组序列比较，全部零差。0、1、4 项在宿主中被拒，核心还检查了 8、9 项。 |
| B3 换序 | `base` 为 `AAADAACCAACADAAC`，`Swap` 为 `CCCDCCAACCACDCCA`。A 代表箭头，C 代表圆点，D 代表菱形。计数从 10/4/2 变成 4/10/2。 |
| B4 缩容及越界 | `Pair` 为 `AAAAAACCAACAAAAC`，12/4/0。03、12 槽回到 A。3 与直连零差，−1 和 −0.1 均全菱形并互差 0，1.9 全圆点。种子 6 改变选形，恢复 5 后零差。 |
| B5 缺口和撤销 | 断 B、全断、缺索引分别报 `MissingInput at list.b`、`list.a`、`list.index`，六种拒绝均保留原图和画面。断朝向场仍按原列表绘制，角度恢复到局部弦。五组编辑各测撤销、重做、恢复接线、撤销、重做。七份工程独立重开，图结构与画面均一致。 |
| B6 逐槽核对 | 10 组 × 4 帧 × 16 槽，640 次判定全部符合预期，未分配 0。`reference/outlines.json` 保留每槽的参考中心、弦角、场值、轮廓差和实测像素数。 |

逐槽方法先在黑底实渲 RGB 的最大通道大于 10 处提取完整八连通域，再用独立原件路径表和旋转局部框归属。每槽只允许一个完整连通域，逐个比较三个候选轮廓的对称差。最佳轮廓最多差 1 个像素，次佳至少差 204 个。`逐槽对照.png` 仅供观察，分类读取全帧。第 42 帧槽号按逻辑身份排列。

核对位置与场时，用原始 `Fields.msfx` 路径图集独立重建未变形弧长、变形后局部弦、缩放、颜色、朝向和透明度。三个列表共用同一几何和三场参考值。逐槽识别后按原序合成，整帧 CPU 参考与 GPU 实测最大差 1 色阶，沿用浮点计算、半精度存储和输出量化的 2 色阶上限。该上限只用于独立参考。实际着色器 `wgsl/effect.wgsl` 在槽中心统一采样，轮廓编号仅输入 `shape_ink`。参考数值没有冒充 GPU 寄存器回读，圆点本身无法从外观反推转角。

## 已知差异与边界

旧 v9 `FieldSchool`、`Opacity-Off` 的直接首画 42 与先画 0 再画 42 分别相差 5、6 像素，最大 1 级。两种顺序各自与事项 70 修正版同序基准逐字节一致，坐标集合无新增或消失，见 `实渲/capture.json` 的 `v9_order`。未更改旧椭圆求值。事项 72 的带线零幅度 7 点和事项 74 的一条连线最小复现留给后续排查，本项未重测或修复。

本次只核对增强版两项、三项和直接连接。与 Only Nodes 对齐槽号及选择规则，原件鱼形换为本地箭头，未主张轮廓逐像素相同。未验证 AE、其他 GPU、任意素材、多于三项或跨版本完全一致性。中文面板通过离屏界面选中列表并截图，按钮逻辑、错误类型、断口提示及恢复走面板测试，未做前台手工拖线验收。

## 复跑

在交付文件夹中运行 PowerShell。需 Python 3.11、Pillow、NumPy，保留相邻旧交付和 Only Nodes 原件，输出目录须为新目录。首次桌面构建期间编辑接口尚未编入依赖，失败记录见 `build.log`，重新编译的成功记录见 `build2.log`。`live.log` 中未保存提示来自测试结束时丢弃临时索引值，七个已保存工程均在新进程复核。

```powershell
$pkg = (Get-Location).Path
$root = Split-Path $pkg
$out = Join-Path $pkg ('复测-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$env:BAE_GPU_BACKEND = 'dx12'
$env:BAE_GPU_ADAPTER = '4070'
$env:BAE_REQUIRE_GPU = '1'
$env:PYTHONUTF8 = '1'
$env:BAE_AEX_ONLY_PLUGIN_PATH = '1'
$env:BAE_AEX_PLUGIN_PATH = "$out/empty"
python -B '验证/复跑/tests/field_shapes.py' --exe "$pkg/bae.exe" --out "$out/live" --previous "$root/波形路径与帧延迟-采样修正版" --school "$root/闭合路径与三场实例" --oracle "$pkg/验证/基准"
python -B '验证/复跑/tests/field_shapes_reference.py' --original 'FieldSchool/Fields.msfx' --shader "$pkg/验证/wgsl/effect.wgsl" --captured "$out/live" --out "$out/reference"
python -B '验证/复跑/tests/field_shapes_sheet.py' $out
python -B '验证/复跑/tests/field_shapes_delivery.py' $pkg "$out/pack"
python -B '验证/复跑/panel.py' "$pkg/bae.exe" "$pkg/FieldShapes.bae" "$out/selected" --select 446 331
```

开发区 `feat/procedural-nodes` 的 `target/native/desktop` 为隔离桌面副本。核心补丁 11 个文件、桌面补丁 8 个文件已对修改前快照回放并逐文件核对。补丁基于事项 58 工作现场，不能直接套到原版或 main。复跑目录提供测试依赖和相关源文件，构建依赖仍使用开发区。核心 8 项、桌面定向 1 项通过，Clippy 通过，Naga 校验 13 份着色器通过。仅运行定向测试。

```powershell
. ./target/session.ps1
cargo test --locked --target 'x86_64-pc-windows-msvc' --test 'field_curve' --test 'field_shapes'
cargo clippy --locked --target 'x86_64-pc-windows-msvc' --lib --test 'field_shapes' -- -D warnings
. ./target/native/environment.ps1
Set-Location -LiteralPath "$area/desktop"
cargo build --locked --target 'x86_64-pc-windows-msvc' -p 'bae' -p 'bae-aex-runner'
cargo test --locked --target 'x86_64-pc-windows-msvc' -p 'bae-ui-motion' --lib 'shape_list_menu_missing_socket_and_history'
```
