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

## 许可

本项目采用 [Apache-2.0](LICENSE)。部分节点签名、编译逻辑和示例改编自 [Kilonova](https://github.com/MAD-Producer/Kilonova)，保留其 [MIT 声明](assets/licenses/Kilonova.txt)。
