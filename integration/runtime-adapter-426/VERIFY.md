# 426.1 独立复验单

在隔离 420.1 与 426.1 源码副本进行。记录前后提交、相同构建输入、共用侧栏摘要、浏览器、CSS 视口、DPR、WebGPU 和项目样例。开发侧仅生成源码。

## 静态边界

1. 对照 sources.json 与补丁路径，核 1.1.0 的 JS/CSS 原件。沿 index.html → runtime-enhanced.mjs → startEditor 检查注入。仅扩展打包入口将来选择别的适配器，共用 app、编辑器、图模型、参数面板、预览调度及通用帧编排均无增强适配器导入。
2. 可用 `rg -n 'runtime-enhanced|compiler\.mjs|preview\.mjs|tools\.mjs|graph\.wasm|WebAssembly|navigator\.gpu|modelContext|createObjectURL|fetch\(' web/app.mjs web/editor.mjs web/graph.mjs web/monitor.mjs web/panels.mjs web/review.mjs web/preview-frames.mjs` 查固定依赖。检查实际导入图与浏览器入口。布局 DOM 与画布接口可用，GPU、Wasm、WebMCP、浏览器文件读写和下载实现各在对应运行时路径上。通用图同步事务仍接注入的 backend。
3. 核 424 的正式、交换及只读权限表。确认本次未插入工程写入或自动提权，原版待接槽位和现行增强实现的边界与文档一致。反向补丁应同时去除新增模块并恢复原入口和调用方。

## 增强行为对照

1. 两份分别构建并开独立站点，核启动、默认流光环、`?template=`、暮光派生、摄像机例、缺资源提示和 395.1 空白图。按既有方法生成波纹点阵及局部场单页，断网从独立文件打开；确认初始例、内嵌 Wasm、示例切换与模块资源。
2. 1200×680 和 420×586 各查中英文，选节点、拖线、同口选择、公开、数值提交/取消、折叠搜索提示与撤销。文件打开、取消、解析错误、超限、旧 ID、真空白图、只读投影拒绝、正在读取时切图。核成功换图清旧提示、失效回执不写入、保存 .baegraph 和网页工程字节及快捷键。已有草稿、历史、选区按原路径变化。
3. WebGPU 可用时核现有预览的跟随、选口、播放、拖动时间、草稿、相机、缩略图、实例和隐藏后的迟到帧。切标签及窄窗收合、重开核当前输出。分别测试 WebGPU 不可用时的原初始化报错、可编辑及可导出路径。使用同图同时间与同浏览器对照；发现差异留两份首差和输入。
4. 核同一图的 .baeplugin 文件名、归档字节、控件分配和原生相机拒绝。WebMCP 开与关分别核入口提示和 24 个工具，其中 21 个编辑器工具及三个显式文档命令；核 graph_template、graph_preview、plugin_export、selection_preview 及一次应用。独立组可运行既有 `tests/web.mjs` 及其三个关联模块；调用方已更新，未增加测试用例。
5. 逆退并按 before 核对，复查单页、网页初始化和同图基础编辑。原生桌面、原版正式／交换、AE、双运行时实包及工程授权另记，当前未构建、运行或验证。
