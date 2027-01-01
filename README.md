<h1 align="center">BAE 增强版</h1>

<p align="center">用节点制作效果，导出插件给原版 BAE 使用。<br><sub>社区版，非官方</sub></p>

<p align="center">
  <a href="https://yukk1o.github.io/BAE-Enhanced/">在线编辑器</a> ·
  <a href="WEB.md">网页与 WebMCP</a> ·
  <a href="docs/plugins.md">插件指南</a> ·
  <a href="https://github.com/Yukk1o/betterAfterEffects/releases/latest">下载 Windows 版</a> ·
  <a href="INTEGRATION.md">参与开发</a>
</p>

## 简介

BAE 增强版是 [BetterEffects（BAE）](https://github.com/FELIXDAD/BetterEffects) 的开源增强工具集。创作者可以用节点连线和 WGSL 定义效果，使用者只需在原版中安装对应的插件。

- **按需使用**。一个效果可以独立打包，参数直接出现在 BAE 的效果控件中。
- **在线制作**。在浏览器里连线、预览和导出，也能通过 WebMCP 让 AI 编辑节点。
- **原生编辑**。在[桌面增强版](docs/desktop.md)里，对照真实图层调节节点，跟随合成时间检查动画。

## 快速开始

打开[脉冲光环](https://yukk1o.github.io/BAE-Enhanced/?template=pulse-ports)，调整光色，点击「导出插件」并下载。在下载目录运行安装命令。

```sh
bae plugin install pulse_ports.baeplugin
```

重新打开 BAE，在纯色层上添加「脉冲光环」，播放时间线即可看到效果。

## 试用程序化节点

在仓库根目录依次运行 `node tools/build-web.mjs` 和 `node tools/build-field-demo.mjs`，用支持 WebGPU 的浏览器打开 `_site/Wave-Field.html`。点击预览下方的播放按钮，调整「网格坐标」的列数或「径向波动」的频率。从「添加节点 → 程序化」可以单独添加五种预设。

[波纹点阵源图](examples/procedural-field.baegraph)与[插件编号表](examples/procedural-field.export.json)配套使用。继续编辑时选择「保存网页工程 .json」可同时保留图和编号。桌面菜单与模板的安装、重建和验证方法见[桌面集成](integration/README.md)。AE 验证范围见[对照说明](docs/aex/procedural.md)。

[局部场示例](examples/local-fields.baegraph)可在「场」分类中分开添加圆形场、线性场、混合场、场重映射和局部着色。网页监视器可把任意浮点输出应用到 50 个对象，桌面示例另有独立的图层关键帧工程。参见[场节点用法和对齐范围](docs/local-fields.md)。

[场驱动实例](examples/instance-field.baegraph)在增强版桌面端使用第 7 版 `Field` 和 `Instances` 端口。一个场同时驱动 50 个实例的缩放与着色，保存连线和半径动画，无需展开图层。参见[操作与限制](docs/instance-field.md)和[桌面集成](integration/README.md)。

[实例朝向与不透明度](examples/instance-transform.baegraph)在第 8 版中加入两个可单独拔线的影响器，沿用同一格心的场权重。参见[角度、透明边缘与尺寸限制](docs/instance-transform.md)。

## 许可

本项目采用 [Apache-2.0](LICENSE)。部分节点签名、编译逻辑和示例改编自 [Kilonova](https://github.com/MAD-Producer/Kilonova)，保留其 [MIT 声明](assets/licenses/Kilonova.txt)。
