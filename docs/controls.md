# 给 WGSL 节点做动画

![棱镜旋钮的效果控件、节点连线和图层预览](images/animated-ports.png)

图中左侧的「旋转」是第 2 秒的关键帧值 23°，右侧节点里的 30° 是模板默认值。预览跟随左侧的图层动画。

用[棱镜旋钮](../examples/prism-dial.baegraph)试一次。给条纹的旋转打上两个关键帧，再让速度跟随表达式变化。

1. 在增强版里选中一个纯色图层，打开「窗口 → 节点图」，选择「棱镜旋钮」，点击「添加到图层」。
2. 在「效果控件」中将「旋转」设为 0°，点开秒表。把时间指针移到第 2 秒，将旋转改为 90°。拖动时间指针，看条纹转动。
3. 给「速度」加表达式 `value + 0.35 * Math.sin(time * Math.PI / 2)`。它会在当前速度上下浮动，原来的关键帧仍然生效。
4. 从图层载入这个效果。右键 WGSL 的 `amount` 输出可以单独检查条纹遮罩，再次右键返回最终画面。

## 哪些端口会出现

双击 WGSL 节点，在「控件设置」里给输入设置默认值，勾选「公开控件」，点「应用更改」，再点「更新效果」。有默认值的输入默认公开，连上其他节点时改由连线提供数值。输出端口用来传递结果。

桌面版的「显示名称」只修改当前界面的语言。中文使用 `name`，英文使用 `english_name`。缺少中文名时显示英文名，缺少英文名时英文界面显示端口键名。切换语言不会改变关键帧绑定。

| 端口定义 | 效果控件 | 传给 WGSL 的值 |
| --- | --- | --- |
| `float` | 滑块 | 按 `range` 限制的数值 |
| `float` + `angle` | 角度 | 度数，传给三角函数前用 `angle * 0.0174533` 转成弧度 |
| `float` + `checkbox` | 复选框 | 关为 0，开为 1 |
| `float` + `popup` | 下拉菜单 | 从 1 开始的选项编号 |
| `vec2` | 二维点 | 两个分量，保留原始单位 |
| `vec3` | 三维点 | 三个分量，保留原始单位 |
| `color` | 颜色 | RGBA 四个分量 |
| `mat4` | 仅接线 | [摄影机或 WGSL 的 4 × 4 矩阵](camera.md#在-wgsl-中使用矩阵) |

[脉冲光环](../examples/pulse-ports.baegraph)把二维点当作 UV 坐标，中心是 `[0.5, 0.5]`。要在合成窗口按像素拖动中心，可把 960 × 540 图层的初始值设为 `[480, 270]`，在 WGSL 里用 `center / vec2f(960, 540)` 换算为 UV。

## 编辑已有工程

- **修改当前图层**时，在效果控件里改值或打关键帧。复制效果后，两份实例各自保存动画。
- **修改模板**时，在节点里编辑默认值。更新效果会保留已有控件的值。新加的控件使用新默认值。「重置」会重置整个效果，在已有动画轨道上会写入当前时间的值。
- **暂时隐藏控件**时，接线或取消公开，再更新效果。断线或恢复公开并再次更新，原来的值、关键帧和表达式会一起恢复。换成其他控件类型后，原轨道会单独保留。
- **修改名字**时，优先改显示名。自动编号取决于节点 `id` 和输入 `key`。要改这两个字段，请在输入上显式保留原编号 `id`。同图编号必须唯一，含渐变的图保留 1 至 5。下拉选项按位置保存，新增选项请放到末尾。
- **引用其他参数**时，可以用表达式关联器生成稳定引用。手写显示名请保持名称唯一。按序号引用时，含渐变的图沿用渐变的 1 至 5 号位置，WGSL 控件从第 6 个开始。没有渐变时从第 1 个开始。

## 用 MCP 写入关键帧

在桌面增强版调用 `node_graph_apply` 后，用返回的 `effects[0]` 定位效果。按 `node` 和 `port` 查找 `parameters` 中的控件，用它的 `attr` 调用 `key_set` 或 `attr_set_expression`。隐藏、已接线的输入不在列表里。下面的 Python 片段使用[测试客户端](../tests/compare_hosts.py)，假定已有 `client` 和目标图层路径 `layer`。

```python
from pathlib import Path

source = Path('examples/prism-dial.baegraph').read_text('utf8')
graph = client.call('node_graph_apply', layer=layer, source=source)
rotation = next(p for p in graph['parameters']
                if p['node'] == 'pulse' and p['port'] == 'angle')
for seconds, angle in [(0, 0), (2, 90)]:
    client.call('key_set', path=graph['effects'][0], attr=rotation['attr'],
                time=seconds * 705_600_000,
                keyframe={'value': {'type': 'float', 'value': angle}})
```

更新已有实例时，将 `effects[0]` 作为 `effect` 传回 `node_graph_apply`。省略该字段会新增效果。

## 发给原版用户

使用[导出插件](plugins.md)生成 `.baeplugin`。原生控件和导出插件分别保存参数编号。更新插件时请保留[导出配置](plugins.md#保留动画参数的编号)，避免关键帧绑定到其他控件。插件包含模板默认值和公开控件。图层关键帧、表达式和当前值保存在工程里。原版工程需要应用导出的插件，包含原生节点效果的工程仍需增强版打开。

[对照脚本](../tests/compare_controls.py)会在独立的 BAE 用户目录中制作两组原生和插件工程，逐个测试控件，保存重开后再比较多个时间点与分辨率。需要 Python 3、Pillow、节点编译器、原版 BAE 和桌面增强版。把路径换成本机位置，并指定新目录保存样例。

```sh
python tests/compare_controls.py --compiler target/release/bae-graph --bae /path/to/bae --enhanced /path/to/enhanced/bae --out ControlDemo
```
