# 0.2.17 桌面集成与扩展输入

以下记录对应第 11 版固定基线。第 12 版「停发后继续飞行」在其独立副本上增补，见[样例、增量安装与独立验证步骤](../docs/particle-flight.md)。原补丁单独使用不含粒子发射。

本次交付是本地源码。`bae-graph-core` 的包版本为 0.1.0，`.baegraph` 格式为 11，BetterEffects 桌面版本为 0.2.17。三个编号各自独立。旧版操作记录见 [多原型](../docs/field-shapes.md)、[路径](../docs/field-curve.md) 和 [采样修订](../docs/ellipse-order.md)，其中的实测数据仅适用于当时版本。

## 集成来源

| 输入 | 固定版本 |
| --- | --- |
| FELIXDAD/BetterEffects 的旧公共祖先 | `8acd52baeb3615fb7bced803d34f589579fe4f62`，0.2.12 |
| 下游桌面集成与配置端口前的节点编辑 | `202621abe6e545829f07353541a8558b3c8a1d84` → `ef05927ebabab6fdf7c6b9ee4d70190bf3b21554` |
| 第 11 版实际桌面输入 | 在上述节点分支上取既有 `target/native/desktop` 的 42 个文件差异，临时索引树 `4b715ede2e0629b8baa53e2c5620e8fe9d3ec31f`。树号不代表提交 |
| 图核心 | 本仓库 `bc3e03082883d4f6a92c44fa4941ded9d5fadd87`。从 Git 内容取清单、许可、源码、资源、示例到桌面 `vendor/bae-graph-core` |
| 官方 `dev` | `34b2fdc631f15469d34098461787b00bc1e601e0`，包含 `main` 发布点 `d83f46d75fa1025ce39ba9aa6a2ede3c426b49d4` |

从共同祖先到这个 `dev` 共 1,032 个提交，含 0.2.13 至 0.2.17 的上游更新。直接采用新工作区的上游树，再三方合入桌面增强差异。保留上游系统对话框、扩展面板与权限、AE 文件拟合写回、退出与重启逻辑、界面标题版本、市场与历史工程样本。增强侧保留图核心、效果节点、配置端口、菜单及画布、合成相机、波形路径、场、实例与多原型、历史粒子采样和导出限制提示。

十个冲突文件的处理见 [同步脚本](sync_desktop.py)。窗口标题合并本地化产品名、版本和原有项目后缀。关于页保留原作者信息和增强版仓库。动画库同时导出中英文参数名与实例下拉选项。AE 导出同时报告节点限制、未写回效果和不可表示内容。两边新增的测试函数分别保留。桌面 `bae-model` 使用相对路径，`bae-motion` 沿用工作区的 `unicode-normalization`，不用访问旧开发目录。网页面板继续拒绝 17 个原生节点命令。

## 生成独立源码

下列方式三选一。只在全新独立的桌面工作树执行一次，`$desktop` 指向上表固定的 `dev`，`$package` 指向解压目录。交付的已合入目录可直接交给独立验证组，勿再次应用补丁。

1. 使用已解决冲突且带图核心的 `desktop-0.2.17.patch`。仅需目标基线和 Git，执行 `git -C $desktop apply --index --whitespace=nowarn "$package/desktop-0.2.17.patch"`。文件 SHA-256 为 `f73e736d2d2718d9e9b39e61c39ab9a394f8cc060df2fcf1ce9bd297982af3ab`。
2. 使用合入前源差异。从本增强版分支根目录运行 `python -B integration/sync_desktop.py $desktop --delta "$package/desktop-v11-source.patch"`。需要 Python 3、Git、本地图核心提交和含旧公共祖先对象的桌面仓库。此方式会先产生预期的十个冲突，再应用指定的处理规则。
3. 已有原集成分支及原桌面快照时，可改用 `python -B integration/sync_desktop.py $desktop --snapshot $snapshot`，其中 `$snapshot` 是旧 `target/native/desktop` 的绝对路径。脚本以独立索引读取原文件，树号或源差异摘要不符时中止。不要把其他改动混入输入。

生成脚本不提交、不清理工作区、不启动宿主。遇到基线或冲突结构变化请保留现场，另行适配。包内旧版分段补丁仅供追溯，不能叠加在本次结果上。

## 原版开发的封装入口

以下路径分别相对于图核心仓库和同步桌面根目录。

| 目标 | 入口和依赖 | 边界 |
| --- | --- | --- |
| 可移植图与编译 | `src/lib.rs` 的 `checked_program`、`src/wgsl.rs` 的 `Compiled::new`，`src/ports.rs`、`src/instances.rs`、`src/curve.rs` 和同目录 WGSL。依赖 `serde`、`serde_json`，保留 `assets/licenses` 与 `LICENSE` | 保留原始图和稳定参数编号。示例见 `examples/field-school.baegraph`、`field-curve.baegraph`、`field-shapes.baegraph` |
| 原版普通效果 | `src/bin/bae-graph.rs`、`src/plugin.rs` 的 `export`。例如 `cargo run --locked --bin bae-graph -- source examples/prism-dial.baegraph --profile examples/prism-dial.export.json -o <全新目录>`。生成 `bae-plugin.toml`、`graph.wgsl`、`locales/zh-CN.toml`。打包再使用原版 `bae plugin pack` | API 1.0 效果。导出器拒绝实时相机和需要第 7 版以上运算的场或实例。不能把第 11 版整图直接当原版效果 |
| 原版扩展面板 | `web/index.html`、`web/app.mjs`、`web/compiler.mjs`、`examples/graph_web.rs` 和 `tools/build-web.mjs`。开发网页用 Node.js、Cargo、`wasm32-unknown-unknown`，从根目录运行 `node tools/build-web.mjs` 生成 `_site` | 原版 `crates/bae-plugin/src/manifest.rs` 要求 API 1.1 的 `[[panel]]` 和包内 HTML。`contents.rs` 白名单缺 `.wasm`、`.baegraph`，`apps/bae/src/shell/cep_views/web.rs` 有资源及脚本策略。原版组须另定受支持的编译与图数据接口，不能直接打包 `_site`，不放宽权限 |
| 完整桌面 | `crates/bae-model/src/effect/image_graph.rs`、`crates/bae-motion/src/node_graph.rs`、`crates/bae-motion/src/effect/{graph,node}.rs`、`crates/bae-ui-motion/src/node_graph.rs`、`crates/bae-effects/src/categories/generate/image_graph.rs`，配合 `bae-anim`、`bae-render`、`bae-host` 及同版 `bae-aex-runner` | 图编辑、命令、撤销、参数求值与 GPU 调度均为桌面集成能力。原版面板只可使用 `crates/bae-script/src/panel.rs` 允许的调用，事务入口为 `apps/bae/src/document/panels.rs` |

第 16 版整幅邻域发光的接入顺序、旧图回退、探针生成和预算边界见[遮罩火花与邻域发光](../docs/spark-glow.md)。

## 交独立组

- 使用仓库 `rust-toolchain.toml` 指定的 Rust 1.100，独立 `target` 和空 `BAE_HOME`。本次沿用节点集成线，另线 `enhanced/isolated-0.2.11` 的安装身份、独立配置和手动更新策略未移入。禁止覆盖已安装版本或共用正式配置。
- 上游 `crates/bae-model/command-schemas.txt` 仍是原版生成表。新增命令在发布版的参数说明可能退回通用对象。`cargo xtask schemas` 会调用 `command_schemas` 测试，交独立组在副本生成、记录差异并核对命令权限，发布前须处理。随后独立构建 `cargo build --locked -p bae -p bae-aex-runner`。
- 检查标题、节点菜单、配置与贴图连线、撤销和重开、相机与普通效果、波形和多原型、旧图采样、AE 导出限制、面板拒绝与扩展打包。桌面锁文件、构建、运行、原版扩展、GPU、AE 和历史回归均未经本次开发侧验证。第 11 版不含新粒子发射入口。
