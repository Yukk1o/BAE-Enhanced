# 桌面工作区与端口菜单 · 371.1

已有 357.1 **用途提示和提示后的菜单** 时，只需接一次 `workspace-after-ports.patch`。在普通画布编辑端口，在文件菜单导入或复制布局后，单独调整分组、位置和别名。两种模式使用同一桌面程序。请先另存布局副本，再返回工程。

包内 `source/` 提供九个改后文件供阅读。`desktop.json` 记录生成时的前件及逐文件摘要，`sources.json` 还列出本地分支、完整提交和样例。`SHA256SUMS.txt` 按原始字节列出除清单自身外的包内文件。未含完整桌面源码、构建环境、二进制、原版扩展或用户工程。

## 安装和回退

仅用于隔离副本。桌面起点为 `FELIXDAD/BetterEffects` 0.2.17 的 `34b2fdc631f15469d34098461787b00bc1e601e0`。增强版生成仓库为 `Yukk1o/workspace-ports-371`，从 `76bfa47a1d4623a9a3d06abc3c5024e561806037` 分出。两仓提交不可互换。检出前设副本 `core.autocrlf=false`，用 LF 原始字节。保留工程、原图及已安装版本。

| 顺序 | 使用的交付件 |
|---|---|
| 1–7 | 265.3 离线包内 `glow_bands`，依次 200.1、199.1、211.1、224.1、232.1、254.1、277.1。第七步用总增量一次 |
| 8、9 | 342.1 `desktop-picker.patch`，347.1 `desktop-color.patch` |
| 10、11 | 357.1 `desktop-hints.patch`，再 `desktop-menu-after-hints.patch` |
| 12 | 本包 `workspace-after-ports.patch`，SHA-256 `e797ea421a33bbd3664c9224f8a44b1cad83c8b28067ddbe6a8e910e53194784` |

逐步按 `sources.json` 的 `apply_before`、`patch` 核补丁 SHA-256。前七个 `inputs/` 路径从 265.3 解压根查找，后四个从各自交付目录查找。每步在桌面副本根先执行 `git apply --check <补丁绝对路径>`，成功后执行 `git apply <补丁绝对路径>`，失败立即停。第十二步前对 `files` 每个磁盘文件用 `Get-FileHash -Algorithm SHA256 -LiteralPath <路径>` 核 `before`，`null` 要求文件不存在。应用后核 `after`，再按既有桌面流程构建。不要转换换行、强套或整文件覆盖。

原 297.1 的 `workspace-desktop.patch` 仅用于取源，不能叠装。已有 297.1 的副本请保留，另取上述路线。357.1 的 `desktop-menu.patch` 是独立菜单路线，也不叠装。244.1、304.1、316.1 和其他旁支未列入前件。366.1 提供样例与保护依据，不加运行补丁。

**撤回**　关闭独立副本，保留另存件。在无后续改动时先核 `after`，按 `git apply -R --check <补丁绝对路径>`、`git apply -R <补丁绝对路径>` 撤回第十二步。核七个 `before`，两个新增文件应不存在。此时仍有 357.1 两项。继续回退依次为提示后的菜单、提示、调色、弹窗、277.1、254.1、232.1、224.1、211.1、199.1、200.1。每步先核对应前后件，再逆套。遇到不符保留现场，改用未改动副本。旧程序不识别工作区时使用备份的普通图，分组信息另留在工作区中。

**309.1 单测旁支**　从第七步另分副本，按其说明核 `palette/purpose.rs` 和 `palette.rs` 后接 `purpose-search-test.patch`。342.1、357.1 改过相关文件，371.1 不触碰它们。联用时在另一个产品副本仅移植测试断言并另记差异，先撤该测试再退产品。单测的原始前件不能替代产品后件。

## 四处共用文件

表中为 SHA-256 前十二位，完整值在 `sources.json` 的 `files`。路径从 `crates/bae-ui-motion/src/` 起算。

| 文件 | 357.1 后 | 371.1 后 | 接入点 |
|---|---|---|---|
| `node_graph.rs` | `a7b7abea7ab2` | `ceab11dfc7fd` | 保留调色会话和忙碌保护。布局副本优先显示，暂停主面板命令与工程同步，进入当帧停止后续对话框 |
| `node_graph/chrome.rs` | `9ef25f22a19d` | `1c4e4d1faf27` | 文件菜单加入两个入口。拖动、画布弹窗、调色或效果编辑未结束时暂不显示。成功进入即停止主工具条和正文 |
| `node_graph/canvas.rs` | `99a3410fcd43` | `28cc820e72ad` | 保留普通画布的通道菜单、选口、用途、冲突提示和调色。副本按代理反查端点，用途提示只读。阻断切型、右键、拖线、插线、手柄和参数编辑，在处理取色与提交前返回 |
| `node_graph/effect_nodes.rs` | `ce2e9a87126f` | `7ab7081d882b` | 保留原绑定判断。以独立场景存储布局，工程画布仍沿用原保存入口 |

`node_graph/effect_nodes/` 下的 `scene.rs`、`frame.rs`、`groups.rs` 和新增 `node_graph/workspace.rs`、`node_graph/workspace/raw.rs` 沿用 297.1 的交付内容。前者分离场景与布局写入，后者保留原文区间、分方向按位核端点、复读候选、同目录临时写入与 `persist_noclobber` 防覆盖。普通图版本、工作区 v1、图核心、端口键、网页、原版和宿主协议均不变。

## 操作及边界

1. 普通「打开图」使用 `examples/independent-axes.baegraph`。展开 `axes` 并放大至 65% 以上，点卡片通道类型。Y 控混色，Z 控 Alpha。保留 Z 时不能无声切成二维。要看同图布局，选「复制当前布局到工作区」。
2. 从文件菜单「导入工作区…」打开 `examples/axes-workspace.json`。组「双路控制」按 Z、Y 声明了两个同名输出。展开组、移动卡片，在「分组和端口别名」更名或收折。多选至少两张未入组的卡片后可分组。用「工作区另存为…」选择不存在的 `.json`，确认另存成功后再「返回工程」并确认丢弃内存副本。打开普通 `.baegraph` 作为工作区时初始组与折叠列表为空。
3. 原版换序须使用「导出工作区」的实际文件。桌面导入以这份文件为基准，按同一组、方向、数组位置核 `node` 和 `port`，仅替换更改的别名。已有声明改身份或换位仍拒绝。不能按同名、代理可见次序推断。桌面副本没有已有声明换序、删除组、历史撤销或自动保存。复制当前布局只取当前图及可映射位置、分组与折叠，不能恢复已被其他入口规范化的原文。混入工程卡片的组会拒绝。

仅接受 297.1 可编辑的完整图子集，限 UTF-8、1 MiB、80 层、紧凑图 256 KiB、512 节点、4096 连线、图 v1–16、`srgb`、`straight`，无外部图像表。节点位置有 f32 精度限制。保留未知字段不代表能执行未知运算。布局不携带宿主绑定、工程动画栈或预览状态。文件系统需支持禁止覆盖的发布操作。AE 路径见 `docs/aex/canvas.md`，尚未验证。本次只生成开发件，未套用、构建、运行、回退或进行双端实窗复验。

## 再生成

在本版增强仓库根运行以下两步，保留 `integration/node-picker/package.py` 及表中原件目录、297.1 与 357.1 的来源清单、357.1 `source/` 与样例、366.1 压缩包。脚本须在该提交的仓库内运行。第一步要求目标和同名 ZIP 均不存在，第二步使用刚生成的目录。安装者无需运行生成器。

```powershell
$root = 'E:/实验性/节点资料/BAE程序化节点'
$out = 'E:/实验性/节点资料/BAE程序化节点/工作区与端口菜单-新副本'
python -B -X utf8 integration/workspace-ports/generate.py --root $root --out $out
if ($LASTEXITCODE -eq 0) { python -B -X utf8 integration/workspace-ports/bundle.py --root $root --out $out }
```
