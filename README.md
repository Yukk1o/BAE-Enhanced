# BAE增强版

在 BAE 的「窗口 → 节点图」中编辑图像效果，给图层添加渐变、时间混色、UV 变换和波浪扭曲。节点源图跟随工程保存，每个图层可以独立修改。当前处于开发阶段。

[桌面版源码](https://github.com/Yukk1o/betterAfterEffects/tree/feat/native-node-graph) · [8 个示例](assets/node-graphs) · [上游 BetterEffects](https://github.com/FELIXDAD/BetterEffects)

## 试用桌面版

按桌面仓库的开发说明准备构建环境，再执行以下命令。Cargo 会从本仓库获取桌面分支锁定的节点核心。

```sh
git clone --branch feat/native-node-graph --single-branch https://github.com/Yukk1o/betterAfterEffects.git
cd betterAfterEffects
cargo build --locked -p bae -p bae-aex-runner
cargo run --locked -p bae -- --safe-mode
```

新建合成并选中一个纯色层。在节点图面板中加载[光波](assets/node-graphs/ripples.baegraph)，添加到图层。再把[波浪扭曲](assets/node-graphs/wave.baegraph)作为第二个效果添加到同一层，播放时间线查看扭曲结果。波浪扭曲会采样它前面的图像。

## 单独验证节点图

本仓库的 Rust 库 `bae-graph-core` 只依赖 Serde 和 serde_json。无需启动桌面应用或创建 GPU 设备。

```sh
cargo test --locked
cargo run --locked --example check -- assets/node-graphs/time-mix.baegraph assets/node-graphs/wave.baegraph
```

- [端口定义](src/ports.rs)规定每种运算可连接的输入与输出。
- [编译器](src/lib.rs)校验 `.baegraph`，按依赖排序，同时识别时间变化和跨区域采样。
- [WGSL 生成器](src/wgsl.rs)为桌面渲染器生成函数和常量表。简单渐变和反相走固定着色器。生成的函数需要宿主提供采样和颜色转换接口。

## 与上游协作

独立仓库维护节点语义、编译和模板。桌面分支负责原生面板、命令、关键帧和渲染。核心升级时在桌面分支固定新的完整提交号，更新锁文件，验证示例和渲染结果。品牌、打包与功能改动分开提交。

通用问题从上游 `dev` 单独开分支，附最小复现和回归测试。增强版的节点依赖和品牌变更留在集成分支。原版插件自动导出、独立 MCP 制作工具和网页编辑器仍在规划中。

## 许可

本项目采用 [Apache-2.0](LICENSE)。部分节点签名、编译逻辑和示例改编自 [Kilonova](https://github.com/MAD-Producer/Kilonova)，保留其 [MIT 声明](assets/licenses/Kilonova.txt)。
