# 在网页上用 AI 制作效果

## 接入浏览器

在支持 stdio MCP 的客户端中添加以下服务器。示例使用本机的 Node.js、npm 和 Chrome，按 [Chrome DevTools MCP 文档](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md#webmcp)启用实验工具。配置只需要在自己的客户端中添加一次。首次运行 `npx` 会下载指定版本。

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": [
        "-y", "chrome-devtools-mcp@1.17.0", "--isolated",
        "--categoryExperimentalWebmcp", "--chromeArg=--enable-features=WebMCP",
        "--no-usage-statistics", "--no-performance-crux"
      ]
    }
  }
}
```

重启客户端，让助手在它启动的独立 Chrome 窗口中打开[网页编辑器](https://yukk1o.github.io/BAE-Enhanced/)。请在同一标签页中编辑。绿色指示灯表示网页已向浏览器注册工具。GitHub Pages 地址是网页地址，客户端通过 Chrome DevTools MCP 与该标签页交互。该服务器还可以操作其浏览器实例中的其他页面，请只在可信客户端中使用，避免在这个独立窗口中登录私人账户。

可以直接把这段话发给助手。

> 打开 https://yukk1o.github.io/BAE-Enhanced/?template=aurora，使用 list_webmcp_tools 获取这个页面的工具。用 execute_webmcp_tool 调用 graph_get，读取 aurora 节点。把表达式里的时间倍率改为 2，保留颜色输入。在 0 秒和 0.5 秒预览，验证后导出插件。

如果浏览器未提供 [WebMCP API](https://developer.chrome.com/docs/ai/webmcp/imperative-api)，仍可手动操作。请确认客户端启动参数、页面 ID 和标签页一致。`execute_webmcp_tool` 的 `input` 是字符串化的 JSON。WebMCP 只在页面打开时可用，工具调用不需要远程后端。

## 16 个工具

| 用途 | 工具 |
|---|---|
| 读取图、检查连线、列出带类型的端口 | `graph_get`、`graph_validate`、`node_list` |
| 切换示例、替换完整有效图、撤销 | `graph_template`、`graph_replace`、`graph_undo` |
| 创建、改属性、移动、删除 | `node_create`、`node_set`、`node_move`、`node_remove` |
| 连接、断开输入 | `node_connect`、`node_disconnect` |
| 发布渐变参数、设置常量控件和插件身份 | `parameter_publish`、`profile_set` |
| 指定秒数返回 PNG 缩略图、请求浏览器下载 | `graph_preview`、`plugin_export` |

分步编辑期间可以存在未连接节点。错误的类型和循环连线会被拒绝。导出前需有唯一的颜色输出，所有节点均参与计算。工具返回的名称、源图和表达式属于用户数据。`plugin_export` 只发起浏览器下载，不会自动安装，下载位置和权限由浏览器管理。

## WGSL 节点

「添加节点」提供两种形式。WGSL 表达式以 `uv` 和 `time` 为输入，WGSL 滤镜还可以读取上游 `color`。表达式可以分行写，返回直通 Alpha 的 sRGB `vec4f`，末尾不加分号。例如，下面的滤镜保留透明度并随时间调节亮度。

```wgsl
vec4f(color.rgb * (0.7 + 0.3 * cos(time + uv.x * 8.0)), color.a)
```

通过 `node_set` 编辑示例可传入以下参数。

```json
{"id":"aurora","key":"expression","value":"vec4f(color.rgb * (0.7 + 0.3 * cos(time * 2.0 + uv.x * 8.0)), color.a)"}
```

`uv` 是归一化二维坐标，`time` 以秒为单位。支持四则运算、负号、括号、向量分量、`vec2f`、`vec3f`、`vec4f`，以及 `sin`、`cos`、`abs`、`fract`、`floor`、`ceil`、`sqrt`、`saturate`、`exp`、`sign`、`round`、`length`、`normalize`、`dot`、`distance`、`min`、`max`、`pow`、`step`、`atan2`、`mix`、`clamp`、`smoothstep`。单条表达式限 2048 ASCII 字节，嵌套和运算数量受限。暂不支持语句、函数定义、循环、纹理操作和自定义绑定。避免除零和无效数学定义域。

含 WGSL 节点的 `.baegraph` 使用 v4 格式。当前桌面增强版分支仍锁定旧核心，使用导出的 `.baeplugin` 即可运行效果。完整连线请在网页中编辑。原有模板的格式保持不变。

## 本地构建

在仓库根目录执行下面的命令，再打开本地服务器地址。网页运行时无需 npm 依赖。托管时发布 `_site` 内容，要求 HTTPS 或 localhost。

```sh
rustup target add wasm32-unknown-unknown
node tools/build-web.mjs
node tests/web.mjs
python -m http.server 8080 --bind 127.0.0.1 --directory _site
```
