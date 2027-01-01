# 节点和端口发现 336.1

`discover({})` 无需工程即可查节点。`inspect` 查显式图，`edit` 返回完整新副本，沿用 330.1 请求和返回。三者都不读当前选区，不修改源件、工程、撤销栈、效果定义或宿主实例。凡提供文档时必须传完整普通图，或含完整图的 v1 工作区。请保留原文。使用者可以丢弃返回值直接回退。

## 先查，再接线

```powershell
node tools/graph-commands.mjs discover discovery/all.json
node tools/graph-commands.mjs discover discovery/gradient.json
node tools/graph-commands.mjs edit examples/gradient.edit.json
node tools/graph-commands.mjs discover discovery/mapping.json
node tools/graph-commands.mjs edit examples/mapping.edit.json
node tools/graph-commands.mjs discover discovery/invert.json
node tools/graph-commands.mjs edit examples/single.edit.json
```

1. 空查询按 283.1 原顺序分页。只找可新增卡用 `{"creatable":true}`。返回 `nodes`、`format_version`、`port_types`、筛选后总数 `total` 和 `next_offset`。下一页保持原条件并令 `offset` 等于返回的 `next_offset`，到 `null` 停止。默认从 0 起每页 16 条，`limit` 可取 1 至 32。目录不持有跨调用状态。
2. `{"key":"gradient","input_type":"vec2","output_type":"color"}` 可找到渐变的 `coordinate` 输入、`color` 输出和 `fields`。用 `inspect` 找到已有节点的实际 ID `tile.2`，再按 `fields` 的 `falloff` 改已有渐变。公开号 5 保留。目录默认值取自新建模板，已有值和公开范围查 `inspect`。
3. 要插入坐标变换，用 `discovery/mapping.json` 明确传 `document`、`from` 和 `to`。从 `tile.1` 的 `value` 到 `tile.2` 的 `coordinate` 能匹配四个二维输入。接线用 `coordinate`，其他三个是变换控制。`occupied_by` 给出目标已有来源。按 `examples/mapping.edit.json` 先断原线，新增 `map.1`，改旋转角度，再接两条线。该图只供副本编辑，326.1 不支持附加变换。
4. `discovery/invert.json` 查直通图中采样和出口间的反相。选精确键 `color_math`，其运算为 `invert`，两个方向的 `color` 都保留。按 `examples/single.edit.json` 先断旧线，再新增 `extra.1` 并连入。单次反相可继续提交给 326.1 检查完整图。`examples/invert.edit.json` 是在已有反相后再反相的旧例，超出同一编译器范围。

### 发现规则

| 请求或结果 | 用法 |
|---|---|
| `key` | 精确、区分大小写，保留点及冒号，不分割 ID，不按中英文名称合并。合法但不存在的键返回空页。 |
| `input_type`、`output_type` | 指候选的输入和输出，条件取交集，类型见 `port_types`。`inputs/outputs` 是完整普通端口，`matches.inputs/outputs` 是按方向匹配的键数组，未限制的一侧保留全部。名称只用于显示。 |
| `document`、`from`、`to` | 提供端点必须带文档。`from` 指已有输出，筛候选输入。`to` 指已有输入，筛候选输出，`occupied_by` 为空表示没有原线。返回原端点。显式类型冲突、错误方向或无效 ID 报错。双向筛选只判断类型，仍要确认确切原线并交 `edit` 终检。 |
| `format_version` | 默认取所传图版本，无图默认 16。只接受 1–16，与显式图冲突拒绝。`min_version` 是此子集中能读的下限，`add_min_version` 是新建模板下限。v1 可读无默认的坐标变换，新增模板需 v2。 |
| `readable`、`creatable`、`reason` | 默认列出所有角色。加 `creatable:true` 只列可选创建键，`false` 只列当前不可新增项。原因分别有 `read_only`、`version`、`template_version`、`already_present` 和 `node_limit`。`role:sink` 出口可当接线目标但不能新增，`inline` 只列 `binding` 专线说明，普通端口为空。330.1 的 `inspect` 仍返回原始绑定线，不可据此把它加入普通候选。 |
| `operation`、`fields` | 新卡运算与可设字段的键、类型、模板默认、枚举或已公开时的数字号。创建时传 `key`，调参时传新卡 ID 与字段键。图已满 512 节点或已有唯一渐变时按显式图限制候选。批量后的常量、大小、可达性和环由 `edit` 检查。 |
| `compiler` | 专指 326.1 `panel.js::identify`。`conditional` 及 `shapes` 表示该卡可能属于五项完整公开的线性渐变或单次原位反相。仅添加渐变模板不会自动公开参数。`unavailable` 表示该编译器无法处理此卡。两种标记均不代表宿主已编译或渲染。 |

无匹配返回 `ok:true,total:0,nodes:[],next_offset:null`。越过末页保留实际 `total`。类型不在目录、未知查询字段或参数专线请求等返回原有错误信封。对用户输入先看 `ok`，不要把错误当作空结果。

## 离线入口

解包后在包根用 Node.js 22 调用，无需安装依赖。命令只写标准输出，失败返回非零退出码。省略文件参数时从标准输入读一份 JSON。

```powershell
node tools/graph-commands.mjs inspect examples/gradient.inspect.json
node tools/graph-commands.mjs edit examples/gradient.edit.json
node tools/graph-commands.mjs inspect examples/invert.inspect.json
node tools/graph-commands.mjs edit examples/invert.edit.json
node tools/graph-commands.mjs edit examples/single.edit.json
```

增强版网页由 `web/app.mjs` 调用 `register(tools(...))`。浏览器提供 `modelContext.registerTool` 时注册 `graph_discover`、`graph_inspect`、`graph_edit`，均标注 `readOnlyHint`，`execute` 返回 JSON 字符串。取消时返回 `E_CANCELLED`。没有该接口时使用离线入口或直接导入 `web/graph-commands.mjs`。本次没有改 Rust 桌面菜单。

```js
import { discover, inspect, edit } from './web/graph-commands.mjs';
const candidates = discover({ input_type: 'vec2', output_type: 'color', creatable: true });
const before = inspect({ document: suppliedWorkspace });
const result = edit({ document: suppliedWorkspace, ops: [
  { op: 'set', node: 'tile.2', key: 'falloff', value: 2 }
] });
if (result.ok) showCopy(result.document);
else showError(result.error);
```

这里的 `suppliedWorkspace` 取自 `examples/gradient.edit.json` 的 `document`，两个显示函数由接入端提供。新副本只有在另行确认、核对目标版本并通过正式写入流程后才可应用。

## 原版组接入

以 `FELIXDAD/BetterEffects` v0.2.18 `10e92330e6c6365972e9906b158fe8d5909d07f4` 的 `docs/plugins/data.md` 和 `plugins/examples/data/make.py` 及 331 的 NodeGraphCommands 0.1.0 为据。原版组在隔离副本替换 `main.js` 并新增 `discover.json`，保留 `inspect.json`、`edit.json` 和原命令表。首次接入取上述四件。三个同步具名导出各收一个对象并直接返回对象。下列为合并示意，已有表不重复声明。

```toml
[permissions]
project = "read"

[script]
entry = "main.js"

[[command]]
id = "discover"
implementation = "script"
entry = "discover"
schema = "discover.json"
agent = "read"

[[command]]
id = "inspect"
implementation = "script"
entry = "inspect"
schema = "inspect.json"
agent = "read"

[[command]]
id = "edit"
implementation = "script"
entry = "edit"
schema = "edit.json"
agent = "read"
```

331 新增登记名 `plugin.local.tools.nodegraph.discover`，MCP 名 `plugin_local_tools_nodegraph_discover`。请把 Schema 纳入打包文件与本地化声明。原 `graph_cli.py` 的 `TOOLS` 白名单加 `discover`，给这个子命令单独接收请求文件，直接传其对象作为 `arguments`，不能再包一层 `document`。空查询也传 `{}`。保留 `tools/list`、唯一性和只读检查，从 `structuredContent.output` 读取脚本返回，校验 `nodes`、`total` 与 `next_offset`。旧 0.1.0 客户端未实现此命令。这里没有新增原生 CLI 或服务。

含前缀命令名限 64 字节。按上游约束留意单个 Schema 256 KiB、脚本 10 秒及 64 MiB。脚本不请求网络、文件、工程写入或应用对象。原版的参数验证、权限或资源限制可能在脚本返回前拒绝调用，需单列记录。不要拿编辑结果直接覆盖旧工程。

## 请求及返回

| 命令或操作 | 输入与效果 |
|---|---|
| `inspect({document})` | 返回 `{ok:true,nodes,parameters,connections}`。节点保留输入顺序和原字段，并附创建键 `key`、`role` 与方向明确的 `inputs/outputs`。常量看 `operation.value`，已存底值看 `input_defaults`，无需连线的目录默认看 `inputs[].default`。公开表按原序附 `numeric_id`、绑定源与目标节点 ID。特殊线仍在 `connections`。 |
| `edit({document,ops})` | 返回 `{ok:true,document}`。先检查输入图，按顺序对副本操作，整批结束再查必接、无环、可达、绑定与布局。允许临时断开，最终只接受完整图。 |
| `{op:"add",key,id,position:[x,y]}` | 用 `sources.json` 的 `create` 键复制目录模板，追加全新 ID。只加普通卡，不生成第二个出口或公开绑定。图版本不足时拒绝，禁止自动升版。 |
| `{op:"disconnect",from,to}` 和 `{op:"connect",from,to}` | 两端都是 `{node,port}`，按原 ID 和方向键精确匹配。先断原线再接新线，每个目标最多新接一次。未改线保持相对次序，新线按请求追加。 |
| `{op:"set",node,key,value}` | 常量键 `value`，渐变键 `mode/a/b/start/end/falloff`，坐标变换键 `translation/rotation/scale/pivot`。仅改默认值，已接入的坐标变换仍由线驱动。一次请求内同一节点同一键只改一次。 |

任一命令失败仅返回 `{ok:false,error:{code,path,message}}`。`ops[i]` 和文档数组从 0 起计，整批终检指向新图的出错位置。按 `code` 分流，不依赖消息文案。

## 数据边界

- 283.1 目录固定字节投影到 `web/command-catalog.mjs`。源图遵循 `src/lib.rs`、`src/ports.rs`，版本 1 至 16，节点 v1，`srgb/straight`。支持目录子集中的固定端口、常量、向量与数值运算、输入采样、渐变、颜色处理和普通叠加。输入输出须同型，目标唯一，仅一个颜色出口，至多一个渐变。图最多 512 节点、4096 线、220 个含未接坐标默认的常量槽。数值和位置绝对值至多一千万。
- `parameter.value` 仅可绑定同名渐变字段，不作为普通可接插口。按 326.1 沿用 `a/b/start/end/falloff` 对应 1 至 5。`set` 指向渐变卡，按公开范围检查并同步更新对应四分量默认值，尾部补零。保留原列表位置、名称、可动画标记与绑定线。未公开项不会自动公开。
- 297.1 的 `local.node-canvas.workspace` v1 保留 `groups`、`folds`、组端口次序与别名、位置和外层附带数据。工作区外层、组和组端口的扩展只按 JSON 值透传。普通图遵循核心严格字段，未知运算、端口、图内附加语义或多余请求字段会拒绝。普通图没有通用关键帧表。样例 `animationSidecar` 是用于检查透传的外层示意数据，实际工程曲线和表达式继续由原实例按参数 ID 持有，本命令不读写。
- 调用边界是已解析的 JSON 值。数组顺序保留，不保留空白、数字拼写或成员重复的原文。文件接入先用原版 `parseSource` 等按原始字节和重复成员把关，离线 CLI 的 `JSON.parse` 不能恢复重复字段。命令另按紧凑 UTF-8 计图 256 KiB、请求 1 MiB，最多 48 层、100000 个值、128 步，拒绝非有限数和不安全整数。
- 不能处理缺线草稿、项目快照、非空素材表、动态着色器、相机、场、实例、遮罩、多遍发光和旧式源节点。未知语义不改图。命令成功只说明副本满足本子集的结构约束，正式编译、预览与宿主写入分开进行。326.1 仍只接受五项完整公开的线性渐变和单次原位反相。

## 来源、生成和回退

增强版 `Yukk1o/graph-discovery-336` 基于 330.1 `8c327719724c32c3521c4397039123dc3bec92a2`。`sources.json` 记录交付提交和输入摘要。独立干净副本在基线先执行 `git apply --check enhanced.patch`，再 `git apply enhanced.patch`，按补丁实际路径替换。已处于交付提交时无需套用。网页按既有构建流程分发 `web`。原版不套增强版补丁。

以下从增强版交付提交根目录再生成，传 283.1 原目录文件、326.1 样例目录及不存在的输出目录。运行时无需旧包。补丁由基线到当前提交导出，未提交的副本不作为补丁生成源。

```powershell
node integration/graph-commands/catalog.mjs '<283.1>/catalog.json'
node integration/graph-commands/package.mjs '<326.1>' '<新目录>'
```

回退可弃用隔离副本。若补丁后没有其他修改，先 `git apply -R --check enhanced.patch`，再 `git apply -R enhanced.patch`。原版恢复 331 的 0.1.0 包和客户端，重启 MCP 重新发现命令。保留旧查询和副本编辑，撤下新增发现注册。任何冲突停止操作，保留请求、原件及诊断。独立复验见 `VERIFY.md`。本组未执行命令样例、未构建、未启宿主。
