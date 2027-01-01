# 手搭渐变与输入反相 · 326.1

供原版组在 **隔离的 API 1.2 面板**中接入。包内有两对可编辑图、工作区、反例、工程效果定义与共用 JS 模块。未改原版或已安装扩展。没有调用宿主、构建、运行着色器或验证画面。所有数值与行为均为源码推导或验收预期。

基于 FELIXDAD/BetterEffects v0.2.18 `10e92330e6c6365972e9906b158fe8d5909d07f4` 静态对照。增强版分支 `Yukk1o/panel-graph-326` 从 317.1 的 `352c4d68f1730df4433120a461e1b8ea2e99f7a5` 分出。图核心沿用 `c7ffc50`。283.1、297.1、316.1 分别提供目录、工作区和预览身份约定。本次只扩展共用编译模块。

## 从 317.1 接入

原版 324 的开发副本若已接入 317.1，只替换原 `panel.js`，继续使用原 `resources.js`。若在增强版仓库的 317.1 干净副本上接入，可改用 `git apply --check panel-only.patch` 后 `git apply panel-only.patch`。两种方式选一。增量只涉及 `integration/panel-api/panel.js`。不覆盖已改副本。回退时恢复原模块和原调用，或在无后续改动时先 `git apply -R --check` 再 `git apply -R`，两条命令都传同一补丁路径。317.1 无法重新编译手搭图，保留其原文与已存效果，不能倒写成模板。

原版接入时移除按 `graph.id` 或固定卡片 ID 分派的外层判断。沿用 `panel/model.js` 的 `parseSource` 检查重复 JSON 成员及原文长度，再走 `inspect`，工作区沿用 `panel/workspace.js` 检查。`identify` 接受解析后的普通图对象。只传工作区的 `graph`，不要传整个信封或工程快照。保留原文、分组、别名及外层未知字段，编译结果不能覆盖源图。编译器另查紧凑 JSON 的 256 KiB 限额，原始图文本也须在解析入口按 UTF-8 限 256 KiB。

```js
const api = globalThis.PanelGraph, resources = globalThis.PanelExamples;
const info = api.identify(resources, currentGraph);
const endpoint = {node:info.roles[info.kind], port:"color"};
const fresh = api.compile(resources, currentGraph, api.newId());
// 只有显式更新并已核实归属时才走下一行。previous 是保存的完整四字段定义。
const update = api.compileUpdate(resources, currentGraph, previous);
```

两条生成路径互斥。`identify` 提供 `kind`、`roles` 和按图内顺序的 `param`。`roles.output` 是出口，`roles.gradient` 或 `roles.invert` 才是其直接供给。查看端口、保存绑定和判断迟到帧都使用实际 ID。图名和卡片名不写入效果名。`compile` 的参数和返回结构与 317.1 相同。`compileUpdate` 仅接受相同程序、类型、键和布局约束的旧定义，按旧声明顺序生成新对象，保留数字号、键、定义 ID 和名称，不修改传入对象。无旧定义、只有匹配名、旧程序不同或不能证明归属时停止更新，不能自动降为新建。更新前展示源顺序、旧顺序和拟写顺序，沿用下文 `updatePlan` 授权流程。

`gradient.baegraph`、`invert.baegraph` 是原件。`*.hand.baegraph` 两图都用 `image_graph`、v16、带点 ID、同名卡片、反序节点与连线。手搭渐变按衰减、尾色、终点、首色、起点公开。`*.hand.definition.json` 的新建顺序为 5、2、4、1、3，`*.update.definition.json` 更新原示例时仍为 1、2、3、4、5。反相始终无参数。**读属性与端口快照须按数字号 1 至 5 组织，不能用新建表的数组下标。** `gradient.workspace.json` 演示工作区隔离。`mapping.json` 给出角色映射及 `reject-*` 的预期错误片段。反例仅作为数据交付，未运行。

## 最短接入

1. 在增强版仓库本分支根运行 `node integration/panel-api/generate.mjs <不存在的新目录>` 可重新生成。使用 Node 的内建模块，无网络依赖。保留 `mapping.json`、两个 `.baegraph` 原件和两套 `.definition.json`、`.pixel.wgsl`、`.port.wgsl` 在开发资料中。生成器直接组装受限样例，未调用 Rust 或 WASM 编译器。
2. 在 311 的 0.1.5 **开发副本**中保留扩展 ID `local.tools.node-graph`，使用 `api = "1.2"`、`host = ">=0.2.18"`。把 `panel.js` 和 `resources.js` 作为包内普通脚本依次加载到业务脚本之前。`resources.js` 内含可信模板和着色器辅助函数，禁止用导入文件替换。网页不依赖 Node、任意路径、网络或外部程序。
3. 311 原包仅申请工程读取及用户选择文件的权限。按功能单独授权。选区、属性和项目查询需 `project = "read"`，原生画面和读回再加 `render = true`，临时着色器再加 `effects = true`。读取绑定加 `storage = true`。正式登记需 `project = "write"` 及 `effects = true`，应用和写属性需工程写，保存绑定再加存储。仅手动交换文件时加 `filesystem = ["read:user-picked", "write:user-picked"]`。不扩大只读版本权限。旧宿主或缺能力时保留原编辑和导出，不发写命令。

```js
const P = globalThis.PanelGraph, R = globalThis.PanelExamples;
const graph = JSON.parse(JSON.stringify(R.gradient)); // 或 R.invert
const candidate = P.compile(R, graph, P.newId());
const predicted = P.predictedMatch("local.tools.node-graph", candidate.id);
// 到这里均未写工程。完成下文的身份检查、备份和确认后才进入写入流程。
```

线性渐变接受 v2 至 v16，输入反相接受 v1 至 v16。节点版本为 1。允许同时改图名、图 ID、节点 ID 和全部对应引用、卡片标签、折叠、布局、节点/线/公开表顺序。沿用 311 `ui.js::publish` 的五个公开键及标准元数据。渐变可成对修改 `input_defaults.<字段>.value` 和 `public_parameters[].default`，例如衰减 `2` 与 `[2,0,0,0]`。五条公开线来自 `parameter.value`，目标必须与 `operation.parameter` 一致。它们与普通 `coordinate` 端口分开核对。拒绝未公开或部分公开的渐变、其他渐变模式、不同参数契约、非原位采样、空缺、多余、冲突、成环或未知语义。不会补线、重命名、修改源顺序或回退到模板。图核心允许的其他结构可留在画布编辑。

## 图源与正式定义

`mapping.json` 列原始字节摘要、参数表、两种 WGSL 摘要及固定演示 ID 对应的预测匹配名。**固定 ID 只供空白副本对照**。正式创建每次分配新 ID。传给宿主的对象只有 `id/name/param/wgsl`，扩展 ID 由宿主加入。`match_name` 取 `defineEffect` 回执。当前算法为 `BAE_FX_` 加扩展 ID、一个零字节及定义 ID 的 FNV-1a 64 位小写十六进制值，补足 16 位。预测只供预查和复核。不能传旧插件的 `plugin_id/effect_id` 或自填 `match_name`。

| 源图与实际接线 | 输出与边界 |
|---|---|
| `examples/published-gradient.baegraph` v2，`uv.value → gradient.coordinate`，五个 `public_*.value` 接同名字段，`gradient.color → output.color` | `gradient.definition.json`。`px.uv` 以当前图层 bounds 内像素中心计算，点控件除渲染尺寸。沿轴投影，长度平方 ≤ 1e-12 取起色，投影饱和后按衰减求幂，插值直通 RGBA。忽略输入颜色，但宿主仍按图层效果求值，不能承诺扩展图层边界 |
| `assets/node-graphs/image-invert.baegraph` v1，`image.image` 和原样 `uv.value` 到 `sample`，`sample.color → invert.color → output.color` | `invert.definition.json`，`param=[]`。同像素输入 `c` 经 `graph_input` 解预乘，sRGB 中取 `1-rgb`，保留 Alpha。更换采样坐标后不能再套本入口 |

两图都经 `graph_output` 按帧线性标志转换回工作空间并预乘一次。源件 `src/math.wgsl` 和 `src/plugin.wgsl` 直接复用。宿主包装器提供 `frame`、`params`、`BaePixel` 和深度处理。不要传 `@compute`、额外纹理绑定或整包 ZIP。

| 公开键 | 数字号 / WGSL / 实例属性 | 参数与初值 |
|---|---|---|
| a | 1 / p1 / param:0001 | color，含 Alpha，[0.1,0.3,0.8,1] |
| b | 2 / p2 / param:0002 | color，含 Alpha，[0.95,0.45,0.15,1] |
| start | 3 / p3 / param:0003 | point，relative，初始比例 [0,0.5] |
| end | 4 / p4 / param:0004 | point，relative，初始比例 [1,0.5] |
| falloff | 5 / p5 / param:0005 | float，默认 1，范围 [0.001,1000]，精度 3 |

位置默认按效果输入尺寸解析，写入后是图层像素，不能总用合成宽高。实例 `property.get` 读取当前求值与 `raw`，空 raw 不能据此清空默认。查询传合成整数 flicks，每秒 705600000。写键用同次查询的 `key_time`，批查询 `properties.get` 每批 1 至 512 项。普通参数调整只对选中效果路径写 `attr.set_at`，表达式驱动时先告知并停止自动写值。更换默认不会覆盖已有属性。更新定义保持同义同型的数字号及 `key`，不随排序、语言或节点名变化。登记已退役号，删除后恢复相同语义用原号，类型或语义改变用从未占用的新号并同步修改 WGSL。禁止重编号、清键、重置、覆盖表达式或仅采样当前值后重建。

**推广到更多图需另接编译器。** `web/compiler.mjs` 的 `compile` 与 `src/plugin.rs::export` 可复用图验证、参数 profile、`wgsl_ids`、着色器和结构化参数来源。`wgsl_controls` 不含全部渐变控件。应从 `Source.manifest` 的效果参数表结构化导出，保留 `profile` 和本地化，针对单遍 `graph_pixel` 增加 `fn pixel(c:vec4f,px:BaePixel)->vec4f { return graph_pixel(c,px); }`，检查命名冲突。面板不接受原包的类别、pass、ROI、flag 和入口自选。`preview` 的桌面程序不可直接交给 `defineEffect`。拒绝动态相机、重采样或整图读取、需要时间标志的图、场与实例、应用遮罩、图层叠加、邻域发光及无法证明同义的自定义代码。多遍发光即使当前增益为零也不自动删节点。只有单独取得受支持的上游切片才可以标明端口查看。

## 同层同名双实例

先保留工程副本、完整原图、所有受影响实例的效果路径、顺序、参数 raw、绑定及上一版定义。记录当前文档代次、选择、图摘要和工程 revision。每步重新读取，交互期间串行禁写。API 1.2 没有项目全局定义列表、仅新建登记或 revision 条件提交，不能保证并发唯一。工程无法独占、归属不清或不能接受该风险时仅导出草稿。

1. **独立创建**。同一图分别 `newId()` 得 A、B，显示名可以相同。遍历 `comp.list → comp.layers → prim.get` 的 `effects` 子目录及子项，按 `attributes.match_name.value.value` 建全工程实例表，检查预期匹配名未用，另查本扩展的定义台账。命中换号，未知或扫描失败停止。高熵新号不能证明未使用的孤立定义不存在。执行下面三个独立步骤，A 和 B 各一次。每个实例另分配 `owner`，不要用图 ID、序号、层名或定义 ID 作实例键。
2. **显式共享**。第一次登记 C 时标为 `shared`，第二次直接用同一回执申请另一实例，另写新的 owner。不要为第二次应用重登定义。复用的是程序和参数布局，各路径的参数值、键、表达式仍独立。修改共享程序前列出全工程所有同匹配名的路径，逐项确认。共享源用一个版本摘要，布局可按实例保存。
3. **更新**。构造完整扫描的 `{path,match,data}` 数组，缺失绑定的行也保留。逐路径 `P.readBinding(bae,path)` 并与外部台账、工作区原文摘要和本次确认的 owner 列表比对。`P.updatePlan(rows,path,approvedOwners,pluginId)` 仅做内存检查，不能证明扫描完整或阻止并发。只允许唯一的独立实例，或全部明确同意共享且来源一致的实例。再用原定义 ID 执行一次 `defineEffect`，不重复 apply，随后逐路径同步新摘要。部分更新即锁定继续写入。

```js
// 以下为原版组写入示意。guard 每次应核对实际项目、选区、路径、预期变更和授权。
await guard("define");
const match = await bae.defineEffect(candidate);
if (match !== predicted) throw Error("unexpected receipt; stop and inspect definition");
await guard("apply");
const [result] = await bae.run([{id:"effect.apply", params:{layers:[layer], match_name:match}}]);
if (result.effects?.length !== 1) throw Error("inspect apply receipt");
const path = result.effects[0];
await guard("store", path);
const prim = await bae.query("prim.get", {path});
if (prim.attributes.match_name.value.value !== match ||
    await bae.store.get(P.key, path) !== undefined) throw Error("binding conflict");
await bae.store.set(P.key, {version:1, path, match, owner:P.newId(), mode:"private",
  definition:candidate.id, digest, sourceText, ledger}, path);
```

`guard`、`layer`、`digest`、`sourceText`、`ledger` 由接入方提供。`digest` 使用定义对应的图源 UTF-8 SHA-256，共享实例布局另记。`ledger` 记录公开键、数字号、类型、退役号和编译版本。`sourceText` 保留原图或完整工作区原文，外存时换为下述引用。按效果路径 `store.get("graph.v1",path)` 回读，`undefined` 表示缺失，`null` 是已存值。上游示例的层级 `graph` 仅可作迁移提示。核不清时只读。

换序只变子项顺序，重新枚举实例和上游链、清除旧帧。`effect.duplicate` 复制属性树及动画，可能连同旧 owner 与旧 path 一起复制，**不自动独立**。冻结两者的定义写入，显式共享时重新确认两路径和新 owner。拆为独立定义需要新建、完整迁移并核回原始动画、表达式、效果状态和顺序后再由用户决定是否移除旧件。没有通用无损换绑命令，本版不自动迁移。删除立即作废路径、发布权和缓存。即使重建得到相同路径和匹配名，也必须核新 owner、来源及文档代次。丢失或复制标识不明时不自动绑定。撤销或重做后重新扫描，不能依赖内存台账猜测真实状态。

## 预览分工

| 目标 | `spec` 与输出 |
|---|---|
| 效果输入 | `{effect:path,before:true}`，只保留该实例之前的链 |
| 已应用结果 | `{effect:path,after:true}`，省略 after 也包含当前效果。后续效果不参与。整层用 `{layer}` |
| 编辑中间端口 | `{effect:path,before:true,wgsl}`，临时节点置于截断链末端，无参数表，不读 `params`。未绑定草稿只能明确选层并标注整层输入，不能假装已关联实例 |
| 取样 | `await bae.frame(spec)` 返回非预乘 RGBA8 ImageData，`transparent:true` 保留透明，默认合黑。`maxSide` 1 至 2048，默认 512，实际可更小 |

`comp/layer/effect` 至多一个，`before/after` 仅效果且互斥。临时 WGSL 限图层或效果。反相的 `sample.color` 可直接看 before，`invert.color` 用包内无参程序。渐变 `gradient.color` 快照按 1920×1080 默认值生成，正式查看须按同一帧读取 1 至 5 号求值，转换为两个直通 RGBA、两个图层像素点和衰减数。颜色或坐标空间不确定时停止，不套默认值。`P.gradientPort` 用 `bae_from_layer` 转到渲染尺寸。不得将临时效果叠在已执行的同一效果之后。

```js
// paint 必须在 null 时同步清空，在 previous/previous-error 时明显标上一次有效帧。
const view = P.monitor(bae, paint);
await view.request({document:openNonce, binding:owner, effect:path, source:chainNonce,
  stage:"port", node:P.identify(R, graph).roles.gradient, port:"color"}, async () => {
  const items = [1,2,3,4,5].map(id => ({path, attr:P.attr(id), time}));
  const rows = await bae.query("properties.get", {items});
  const wgsl = P.gradientPort(R, rows.map(row => row.value.value));
  return {effect:path,before:true,time,transparent:true,maxSide:512,wgsl};
});
```

沿用 316 的实际目标语义，固定、跟随和最终输出先解析成真实节点及端口。最终输出还要包含直接供给端，删除固定目标回退最终，跟随无输出临时用最终。上述字符串身份中 `openNonce` 每次打开都换，`chainNonce` 包含合成、层、输入链、重绑代次、输出供给及显示语义。时间或普通参数改变重新请求，同身份才允许上次有效帧。选择切换、目标未解析、项目替换、重绑、删除、隐藏或失去权限时在任何异步工作前 `view.reset()`。通过 `selectionChanged/timeChanged/projectChanged` 及本地编辑发起刷新，`full` 或不明变更先清空重读。一个面板只设一个协调器。旧查询、成功、失败及 `cancelled` 都不能覆盖新状态。宿主播放时原生和读回合计每秒最多 12 次，主预览吃紧可暂停，合并请求且不保证逐帧。

原生 `preview(element,spec,over)` 每面板一个区域，返回代表接受请求。宿主会沿用 `surface.image`，相同 WGSL 还可复用旧 lane。跨身份须先遮住区域、串行 `await bae.preview(null)`，复核代次后再挂载，过期挂载也先撤掉。撤销原生区不取消独立的 frame 请求。原生没有逐帧身份回执，要求严格归属时全程撤掉原生区，仅用上述带代次的读回绘制。不能靠 CSS 清空或等待固定毫秒证明帧来源。

## 限额、失败与回退

| 范围 | 硬边界与处理 |
|---|---|
| 效果定义 | 单份含宿主注入的 plugin 的 JSON 最多 256 KiB，每工程所有定义合计 1 MiB、64 份，替换排除旧份。名称各 1 至 31 UTF-16 单元，数字号 1 至 9999999。超限停止登记，外存源码不能扩容 |
| 私有数据 | 每扩展每作用域 256 键，值序列化合计 256 KiB，每扩展全工程 1 MiB。键 1 至 64 个 ASCII 字母、数字或 `._-`。保存 `.aep` 时所有扩展私有数据合计 4 MiB，效果定义另计。本机 local 每扩展 256 键及整个对象 64 KiB，不承担工程绑定 |
| 写命令与外存 | `run` 每批 1 至 4096 条，含包装最多 1 MiB。用户挑选文件上限 16 MiB，建议名最多 255 个 UTF-8 字节，无路径回执。取消为 null，成功保存为 true。无排他新建保证 |

按 UTF-8 序列化后大小预留包装和转义成本，已有用量未知以宿主拒绝为准。超私有数据预算先用 311 手选另存新文件并重选核对原字节，绑定仅写 `{external:{suggestedName,bytes,sha256,format,version}}` 加必要身份、映射与摘要。不能拆键绕限。引用也超限、取消、摘要不符或超文件上限时保留原件并停止，重开缺外存只显示已登记效果，禁止猜图。`.bae` 随工程带定义，`.aep` 用 XMP，BAE 重读会重新检查，AE 本身不执行。

写前存离线恢复点及分步回执，记录阶段、路径、旧值、定义 ID、错误码和可用行列号。`defineEffect` 失败停止；成功后 `run` 失败可能留下定义。单批 `run` 失败不提交，成功一次撤销。`store.set` 另一步可撤销，失败时可能留下未绑定效果，禁止直接重跑创建。回执丢失先重扫。能确认同一实例时只补缺失记录，无法证明时保留现场。在无其他变更的隔离副本中由用户按实际成功历史逆序撤销存储、应用、定义，每次重读。共享更新须逐项撤销已成功的存储，再撤销全局定义。协作交错、旧定义缺失或跨工程时停止自动恢复，打开写前副本。没有跨 API 原子事务、无条件删除闲置定义或面板通用撤销接口。撤下集成只需恢复原 311 包，工程修改另行恢复。

## 源码定位

- 固定上游 `docs/plugins/panel-api.md`、`plugins/examples/node-graph/{bae-plugin.toml,graph.js}`。参考示例的 `target/load/edit` 和应用回执，避免复用单层单记录假设。
- `apps/bae/src/shell/cep_views/{bridge.js,web.rs,web/preview.rs,web/storage.rs}` 的 `preview/frame`、权限、`request/update`、`store`。`crates/bae-ui-motion/src/panel_preview.rs` 的 `Spec::check`、`restart`、`enqueue`、`pixels`。
- `crates/bae-plugin/src/{project_effects.rs,wgsl.rs,effect_def.rs}` 的 `match_name/port/load/prepare`、`pixel_kernel`、参数转换。`crates/bae-motion/src/{effect.rs,extension_data.rs}` 的 `instance_default`、`ReorderEffects`、`DuplicateEffects`、`define_effect/address/set`。`crates/bae-model/src/effect.rs::param_attr`。`crates/bae-plugin/tests/project_effects.rs` 仅作上游用例来源。
- 增强版 `src/lib.rs::Control`、`src/ports.rs::samples_in_place`、`src/plugin.rs::Source::gradient` 与 `export`、`src/wgsl.rs::lower`、`web/compiler.mjs`、`integration/monitor/README.md`、`docs/aex/images.md` 第 12、13 节。双端复验见 `VERIFY.md`。
