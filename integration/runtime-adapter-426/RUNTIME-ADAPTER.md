# 编辑器运行时接口 426.1

增强网页以 `web/runtime-enhanced.mjs` 为启动入口。它选择增强服务，并调用 `startEditor(defineRuntime(services))`。`app.mjs` 负责界面和事务编排。`editor.mjs`、`graph.mjs`、`monitor.mjs`、`preview-frames.mjs` 与共用侧栏由两种运行时复用。现有增强编译、预览与工具由适配入口组合，无需改动图格式或参数 ID。每个页面启动一次。

## 能力矩阵

| 能力 | 426.1 增强网页 | 原版正式 API 1.2 | 原版交换 API 1.1 |
| --- | --- | --- | --- |
| 编辑普通本地图、端口、撤销 | 已接现有实现 | 待接共享入口，保留原工作区及本地草稿 | 同正式 |
| 本地预览 | 已接现有渲染器，无法取得 WebGPU 时沿原错误提示继续编辑 | 待接可解释分支，保持本地预览与宿主选源独立 | 待接同一本地能力 |
| 示例加载 | 已接网页相对资源、单页内嵌资源 | 打包内资源，按可解释节点选择 | 同正式 |
| 打开与另存 | 已接浏览器文件选择与下载 | 仅可见面板内明确用户动作，可用手选桥时接入 | 关闭宿主文件选择，走文本交换 |
| 文本交换 | 暂未声明独立服务 | 待接现有文本路径，可作为缺桥时的入口 | 待接主路径，保持原限制 |
| 效果插件导出 | 已接现有 `.baeplugin` 下载，摄影机的既有禁止条件相同 | 无此能力 | 无此能力 |
| 外部工具注册 | 已接 WebMCP，浏览器无接口时仍可看帮助 | 无 | 无 |
| 工程结构 | 无宿主工程能力，普通导入拒绝只读投影 | 通过 `query`，按选择读取只读快照 | 同为只读，仅依赖旧桥支持的查询与通知 |
| 宿主原生预览、选源 | 无 | 待接正式桥，需授权、可见、完整选源与来源核验 | 关闭，即使模型运行于新版宿主 |

后两列为下一阶段的接入边界，依据 424 e2480 的 RUNTIME-CONTRACT、两份清单与复验单。0.1.22 参考源码 ZIP SHA-256 为 `0e22b868da077db704a98782bff30b07d4fd60e7f6a463d2cafa5f00d7983b9e`。原版正式与交换来自同一扩展适配器的固定档位。运行期探测只能收窄档位能力。

## 当前调用签名

```ts
type MaybePromise<T> = T | Promise<T>;
type LocalProject = { graph: BaeGraph; options: ExportOptions; camera?: Camera };
type Endpoint = { node: string; port: string };
type Output = [] | [node: string, port: string];
type PortSignature = { inputs: [string, string][]; outputs: [string, string][] };
type Connection = { /* 每个适配器内部的不透明编译结果 */ };
type RenderFrame = { timed: boolean; sampled: boolean; usesCamera: boolean };
type EffectReceipt = { file: string; bytes: number; matchName: string; downloadRequested: boolean };

interface GraphCore {
  ports(operation: Operation): PortSignature;
  compile(graph: BaeGraph, options: ExportOptions): CompileResult;
  preview(graph: BaeGraph, target: Output): Connection;
  packPlugin?(result: CompileResult): Blob;
}
interface LocalPreview {
  initialMessage: string;
  renderer(canvas: HTMLCanvasElement, lost: (message: string) => void): Promise<{
    prepare(program: Connection): Promise<RenderFrame>;
    draw(frame: RenderFrame, seconds: number, divisor: 1 | 2 | 4,
      destination: HTMLCanvasElement, lens?: CameraSample): void;
    thumbnail(frame: RenderFrame, seconds: number, divisor: 1 | 2 | 4,
      lens?: CameraSample): string;
  }>;
}
interface RuntimeServices {
  id: string;
  loadCore(): Promise<GraphCore>;
  examples?: {
    titles: Record<string, string>;
    initial(): Promise<LocalProject>;
    load(key: string): Promise<LocalProject>;
  };
  preview?: LocalPreview;
  files?: {
    bindOpen?(callbacks: {
      trigger: HTMLButtonElement;
      revision(): number;
      receive(decoded: unknown): void;
      onError(error: Error): void;
    }): void;
    write?(request: {name: string; text: string}): MaybePromise<void | false>;
  };
  effectExport?: { write(editor: Editor): MaybePromise<EffectReceipt> };
  tools?: {
    shortcut?: [name: string, description: string];
    label(count: number): string;
    connect(context: {
      editor: Editor;
      snapshot(seconds?: number, target?: Endpoint, divisor?: 1 | 2 | 4): Promise<Snapshot>;
      exportEffect?: () => MaybePromise<EffectReceipt>;
      scope: SelectionScope;
    }): Promise<number>;
    help(count: number, selected: string[]): void;
  };
}
```

- `loadCore` 初始化可异步，随后 `ports`、`compile` 和 `preview` 的图侧计算保持同步。图校验、候选副本、状态提交与一次撤销同栈完成。编译结果须维持现有用到的 `matchName`、`controlCount`、`wgslControls`、`wgslIds` 和 `nativeOnly` 语义；增强写出仍使用同一分配结果。扩展的本地求值器须提供等价的本地同步接口；宿主异步读写留在外层。特定运行时的编译与预览程序只由匹配的后端解释。
- 示例由运行时拿资源并用 `prepareTemplate(key, loadJson)` 复用示例变换。普通图、文件或示例替换仍在共用入口经过原校验；不存在示例服务时以独立空白本地图启动。
- `bindOpen` 同步绑定用户触发按钮，内部可启异步选择。打开时记录 `revision()`，在回执、解码和提交前复核当前文档代际。取消时不调用 `receive`；失败经 `onError`，过期不提交。增强网页维持 512 KiB 限额、JSON 读取与允许路径校验。文件 `write` 接收调用时的序列化快照。同步浏览器下载保留原触发时机，异步桥以 `false` 表示取消，不关闭当前保存页。正式适配还须以 424 的桥和工程代际复核文件回执。
- `defineRuntime` 以实际提供的服务推导只读能力对象。增强适配器提供具体实现。共用编辑器入口根据打开、保存、导出和工具能力显示动作。无 WebGPU 的增强浏览器仍保留原错误与导出路径。

## 扩展服务槽位与 424 映射

下面是 `defineRuntime` 接受但本轮未由 `startEditor` 调用的槽位。选择模型、只读视图、两种交换语义与打包须在后续正式挂载。保留 424 的宿主桥方法、权限和上限，并在适配器内完成下列映射。

```ts
type Ticket = { epoch: number; signal?: AbortSignal };
type SnapshotRef = { id: string; epoch: number; document: unknown; readonly: true };
type Source = { id: string; label: string }; // id 由适配器绑定到经校验的完整来源
type Surface = { element: HTMLElement; over: HTMLElement[]; visible: boolean };
type PreviewLease = {
  update(surface: Surface): Promise<void>;
  close(): Promise<void>;
};
interface ExtensionServices {
  project?: {
    readSnapshot(ticket: Ticket): Promise<SnapshotRef | null>;
    subscribe(listener: () => void): () => void;
  };
  hostPreview?: {
    listSources(ticket: Ticket): Promise<Source[]>;
    open(source: Source, surface: Surface, ticket: Ticket): Promise<PreviewLease>;
  };
  exchange?: {
    importText(text: string, kind: "graph" | "workspace", ticket: Ticket): Promise<unknown>;
    exportText(document: unknown, kind: "graph" | "workspace", ticket: Ticket): Promise<string>;
  };
}
```

- `readSnapshot` 使用 424 的 `selection.get`、`comp.layers`、`prim.get` 与首尾复核。快照只进只读视图，不调用普通图替换。项目及选择通知只使旧票据失效，选源时重新读取。没有工程写入槽位。
- 预览从实际画面区显隐、边界与滚动计算 `Surface`，向正式桥传 DOM 元素及最多 16 个遮挡元素；不把宿主表面当作本地图像像素。隐藏、换图、换源、工程或选择改变后作废票据，串行释放 `preview(null)`。异步旧挂载的清理责任留在适配器，关闭和重开不复用未经复核的源。播放头按 424 的 flicks 读取。
- 正式文件桥只在用户明确操作时挂到 `files`。只读工程和归属不明的来源禁止写入。交换档不挂文件及原生预览服务，也不用浏览器下载冒充宿主授权。文本和工作区按 424 的字节限制、版本、分组、折叠和真实端点往返，空白工作区与完整图分别处理。
- 原版档位、桥权限、宿主快捷键、locale、包清单及许可证以 424 资料为准。增强侧仍使用共用侧栏 1.1.0 的封存实件。此件未提供原版兼容层、运行结果或统一打包产物。
