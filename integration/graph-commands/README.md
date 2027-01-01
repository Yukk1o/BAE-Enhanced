# 节点图查询与副本编辑 330.1

两端传入同一份 JSON。`inspect` 查图，`edit` 返回完整新副本。两者都不读当前选区，不修改源件、工程、撤销栈、效果定义或宿主实例。输入必须是完整普通图，或含完整图的 v1 工作区。请保留原文。使用者可以丢弃返回值直接回退。

## 离线入口

解包后在包根用 Node.js 22 调用，无需安装依赖。命令只写标准输出，失败返回非零退出码。省略文件参数时从标准输入读一份 JSON。

```powershell
node tools/graph-commands.mjs inspect examples/gradient.inspect.json
node tools/graph-commands.mjs edit examples/gradient.edit.json
node tools/graph-commands.mjs inspect examples/invert.inspect.json
node tools/graph-commands.mjs edit examples/invert.edit.json
node tools/graph-commands.mjs edit examples/single.edit.json
```

增强版网页由 `web/app.mjs` 调用 `register(tools(...))`。浏览器提供 `modelContext.registerTool` 时注册 `graph_inspect`、`graph_edit`，均标注 `readOnlyHint`，`execute` 返回 JSON 字符串。取消时返回 `E_CANCELLED`。没有该接口时使用离线入口或直接导入 `web/graph-commands.mjs`。本次没有改 Rust 桌面菜单。

```js
import { inspect, edit } from './web/graph-commands.mjs';
const before = inspect({ document: suppliedWorkspace });
const result = edit({ document: suppliedWorkspace, ops: [
  { op: 'set', node: 'tile.2', key: 'falloff', value: 2 }
] });
if (result.ok) showCopy(result.document);
else showError(result.error);
```

这里的 `suppliedWorkspace` 取自 `examples/gradient.edit.json` 的 `document`，两个显示函数由接入端提供。新副本只有在另行确认、核对目标版本并通过正式写入流程后才可应用。

## 原版组接入

以 `FELIXDAD/BetterEffects` v0.2.18 `10e92330e6c6365972e9906b158fe8d5909d07f4` 的 `docs/plugins/data.md` 和 `plugins/examples/data/make.py` 为据。只取 `main.js`、`inspect.json`、`edit.json`。前者是内嵌目录的单文件脚本，两个同步具名导出各收一个对象并直接返回对象。后两件为输入 JSON Schema。插件清单、命令注册、宿主桥接由原版组负责。下列为清单片段，合并进对应表，不重复声明表。

```toml
[permissions]
project = "read"

[script]
entry = "main.js"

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

命令用 `plugin.<插件ID>.inspect` 或 `.edit`，MCP 名使用 `plugin_`、点转下划线的插件 ID 和 `_inspect` 或 `_edit`。含前缀计 64 字节。按上游约束留意单个 Schema 256 KiB、脚本 10 秒及 64 MiB。脚本不请求网络、文件、工程写入或应用对象。原版的参数验证、权限或资源限制可能在脚本返回前拒绝调用，需单列记录。不要拿编辑结果直接覆盖旧工程。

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

增强版 `Yukk1o/graph-commands-330` 基于 326.1 `f521f99108b37a1d645e553b00ba3999ca54eefe`。`sources.json` 记录交付提交和输入摘要。独立干净副本在基线先执行 `git apply --check enhanced.patch`，再 `git apply enhanced.patch`，按补丁实际路径替换。已处于交付提交时无需套用。网页按既有构建流程分发 `web`。原版只加载脚本三件，不套增强版补丁。

以下从增强版交付提交根目录再生成，传 283.1 原目录文件、326.1 样例目录及不存在的输出目录。运行时无需旧包。补丁由基线到当前提交导出，未提交的副本不作为补丁生成源。

```powershell
node integration/graph-commands/catalog.mjs '<283.1>/catalog.json'
node integration/graph-commands/package.mjs '<326.1>' '<新目录>'
```

回退可弃用隔离副本。若补丁后没有其他修改，先 `git apply -R --check enhanced.patch`，再 `git apply -R enhanced.patch`。原版撤下两条新增注册及对应脚本和 Schema，保留原插件及 326.1 编译器。任何冲突停止操作，保留请求、原件及诊断。独立复验见 `VERIFY.md`。本组未执行命令样例、未构建、未启宿主。
