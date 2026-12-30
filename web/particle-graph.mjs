// Particle graphs use native graph endpoint shapes. Every user node is a real graph,
// with explicit inlet/outlet nodes. No user code or effect-specific macros are loaded.
export const clone = (v) => structuredClone(v);
const port = (key, name, type) => ({ key, name, type });
const number = (key, name, value, min, max, step = 1) => ({
  key,
  name,
  type: 'float',
  default: value,
  min,
  max,
  step,
});
const tint = (key, name, value) => ({ key, name, type: 'color', default: value });
const float = (k = 'value', title = '数值') => port(k, title, 'float');
const stream = () => port('particles', '粒子流', 'particles');
const shape = (key = 'instance', name = '实例') => port(key, name, 'instance');
const image = () => port('image', '图像', 'image');
const width = () => number('width', '宽度', 1, 0.05, 5, 0.01);
const angle = () => number('angle', '角度', 0, -360, 360);
const factor = () => number('factor', '比例', 0.5, 0, 1, 0.01);
const define = (name, category, inputs, outputs, description) => ({
  name,
  category,
  inputs,
  outputs,
  description,
});
const op = (name, ins, description) =>
  define(name, '粒子', [stream(), ...ins], [stream()], description);
const make = (name, ins, description) => define(name, '实例', ins, [shape()], description);
const math = (name, ins, description) => define(name, '数值', ins, [float()], description);
const xy = (a = 0, b = 0) => [
  number('x', '水平', a, -1000, 1000),
  number('y', '垂直', b, -1000, 1000),
];
const rgb = (r, g, b) => [r / 255, g / 255, b / 255, 1];
const scalar = (key, name, v) => ({ key, name, type: 'float', default: v, step: 0.01 });
export const library = {
  source: define(
    '发射源',
    '粒子',
    [
      number('rate', '每秒粒子', 80, 0, 600),
      number('life', '寿命 · 秒', 3, 0.1, 8, 0.1),
      number('radius', '半径', 8, 0, 480),
      ...xy(),
      number('seed', '随机种子', 37, 1, 9999),
    ],
    [stream()],
    '从圆形区域生成粒子。位置以画面中心为原点，向右、向下为正。',
  ),
  launch: op(
    '初速度',
    [
      number('speed', '速度', 140, 0, 720),
      number('angle', '方向', -90, -360, 360),
      number('spread', '张角', 360, 0, 360),
    ],
    '出生时赋予速度。方向 0° 朝右，−90° 朝上。',
  ),
  force: op('加速度', xy(0, 85), '每一步给粒子施加水平与垂直加速度，也可以用来模拟重力。'),
  drag: op('阻力', [number('drag', '阻力', 0.6, 0, 8, 0.01)], '按时间衰减每颗粒子的速度。'),
  vortex: op(
    '旋涡',
    [number('turn', '旋转速度', 52, -360, 360)],
    '在每个模拟步旋转速度方向，单位为度每秒。',
  ),
  scatter: op(
    '扰动',
    [number('force', '力度', 280, 0, 1500), number('frequency', '频率', 0.8, 0, 6, 0.05)],
    '为每颗粒子施加平滑变化的加速度。',
  ),
  combine: define(
    '合并粒子',
    '粒子',
    [port('a', '粒子 A', 'particles'), port('b', '粒子 B', 'particles')],
    [stream()],
    '将两路粒子合并，保留每个发射源的独立运动。',
  ),
  style: op(
    '设置粒子外观',
    [
      shape(),
      number('size', '直径', 18, 0.1, 150, 0.1),
      number('alpha', '不透明度', 1, 0, 1, 0.01),
      angle(),
    ],
    '给每颗粒子设置独立的实例、大小和旋转。可在合并前使用。',
  ),
  render: define(
    '粒子渲染',
    '粒子',
    [
      stream(),
      shape(),
      number('size', '直径', 20, 0.1, 180, 0.1),
      angle(),
      number('opacity', '不透明度', 1, 0, 1, 0.01),
      number('fade', '末段淡出', 0.3, 0, 1, 0.01),
    ],
    [image()],
    '把实例连到紫色端口。未连线时使用圆点，粒子流上的外观优先。',
  ),
  disk: make(
    '圆形实例',
    [tint('tint', '颜色', rgb(118, 199, 255)), number('soft', '柔边', 0.15, 0, 1, 0.01), width()],
    '一个可缩放的圆或椭圆，也可作为柔和的光晕。',
  ),
  star: make(
    '星形实例',
    [
      tint('tint', '颜色', rgb(255, 218, 116)),
      number('points', '角数', 4, 3, 12),
      number('inner', '内径', 0.22, 0.04, 1, 0.01),
      width(),
    ],
    '用角数和内径构造星形。把内径调到 1 可以得到多边形。',
  ),
  ring: make(
    '圆环实例',
    [
      tint('tint', '颜色', rgb(116, 240, 211)),
      number('thick', '线宽', 0.15, 0.01, 1, 0.01),
      width(),
    ],
    '可调线宽的圆环。',
  ),
  bitmap: define(
    '载入图片',
    '图像',
    [],
    [image()],
    '从本机载入图片。图片缩略图随节点图和封装一起保存。',
  ),
  sprite: make(
    '图像实例',
    [image(), width()],
    '把图像节点输出作为粒子纹理，可连接本地图片或另一条粒子渲染分支。',
  ),
  stack: make(
    '叠加实例',
    [shape('a', '底层'), shape('b', '上层')],
    '先画底层，再画上层。两个输入均可来自用户封装节点。',
  ),
  transform: make(
    '变换实例',
    [
      shape(),
      number('scale', '缩放', 0.65, 0.01, 4, 0.01),
      angle(),
      number('alpha', '不透明度', 1, 0, 1, 0.01),
      number('x', '水平偏移', 0, -1, 1, 0.01),
      number('y', '垂直偏移', 0, -1, 1, 0.01),
    ],
    '变换实例内容。偏移相对于实例直径。',
  ),
  switch_shape: make(
    '选择实例',
    [shape('a', '实例 A'), shape('b', '实例 B'), number('select', '选择', 0, 0, 1, 0.01)],
    '选择值低于 0.5 时用 A，否则用 B。连接逐粒子随机值即可混合两种实例。',
  ),
  attributes: define(
    '粒子属性',
    '逐粒子',
    [],
    [
      float('age', '归一年龄'),
      float('index', '编号'),
      float('speed', '速率'),
      float('x', '位置 X'),
      float('y', '位置 Y'),
      float('heading', '方向'),
    ],
    '读取正在处理的单颗粒子。归一年龄从出生的 0 增长到消失前的 1。',
  ),
  random: define(
    '逐粒子随机',
    '逐粒子',
    [number('seed', '随机种子', 8, 0, 10000)],
    [float()],
    '每颗粒子出生时确定一个 0 到 1 的值，并在其一生中保持不变。',
  ),
  clock: math('时间', [], '当前模拟秒数。'),
  scalar: math('数值', [scalar('n', '数值', 1)], '可以把一个数值同时接到多个端口。'),
  map: math(
    '范围映射',
    [scalar('x', '输入', 0.5), scalar('low', '起点', 0), scalar('high', '终点', 1)],
    '把 0 到 1 映射到起点与终点之间。超出范围时使用端点值。',
  ),
  add: math('相加', [scalar('a', 'A', 0), scalar('b', 'B', 1)], '将两个数值相加。'),
  multiply: math('相乘', [scalar('a', 'A', 1), scalar('b', 'B', 2)], '将两个数值相乘。'),
  sine: math(
    '正弦波',
    [scalar('phase', '相位', 0), scalar('frequency', '频率', 1)],
    '按周期输出 0 到 1 的连续波形。可连接时间或粒子的归一年龄。',
  ),
  swatch: define(
    '颜色',
    '数值',
    [tint('tint', '颜色', rgb(123, 223, 255))],
    [port('color', '颜色', 'color')],
    '将颜色连接到实例，也可以公开为封装控件。',
  ),
  blend: define(
    '混合颜色',
    '数值',
    [tint('a', '颜色 A', rgb(255, 226, 125)), tint('b', '颜色 B', rgb(240, 86, 74)), factor()],
    [port('color', '颜色', 'color')],
    '用逐粒子属性或时间控制两种颜色的混合。',
  ),
  glow: define(
    '辉光',
    '图像',
    [image(), number('radius', '半径', 8, 0, 42), number('gain', '亮度', 1.4, 0, 4, 0.05)],
    [image()],
    '对上游图像叠加柔和光晕。',
  ),
  over: define(
    '图像合成',
    '图像',
    [port('a', '底图', 'image'), port('b', '上图', 'image')],
    [image()],
    '合成两张带透明通道的图像。',
  ),
  display: define(
    '最终输出',
    '输出',
    [image()],
    [],
    '当前合成的输出。由最终图像决定预览和导出内容。',
  ),
};
export const typeLabels = {
  particles: '粒子流',
  instance: '实例',
  image: '图像',
  color: '颜色',
  float: '数值',
  integer: '整数',
  angle: '角度',
  pixels: '像素',
  speed: '速度',
  seconds: '秒',
  rate: '发射率',
  acceleration: '加速度',
  angular: '角速度',
  frequency: '频率',
  ratio: '比例',
};
export const numeric = Object.keys(typeLabels).slice(4);
export const units = {
  pixels: 'px',
  seconds: 's',
  speed: 'px/s',
  angle: '°',
  angular: '°/s',
  frequency: 'Hz',
  acceleration: 'px/s²',
  rate: '颗/秒',
  ratio: '0–1',
};
export const fieldType = (p) => numeric.includes(p.type) || p.type === 'color';
const semantics = {
  source: {
    rate: 'rate',
    life: 'seconds',
    radius: 'pixels',
    x: 'pixels',
    y: 'pixels',
    seed: 'integer',
  },
  launch: { speed: 'speed', angle: 'angle', spread: 'angle' },
  force: { x: 'acceleration', y: 'acceleration' },
  vortex: { turn: 'angular' },
  scatter: { force: 'acceleration', frequency: 'frequency' },
  style: { size: 'pixels', alpha: 'ratio', angle: 'angle' },
  render: { size: 'pixels', opacity: 'ratio', fade: 'ratio', angle: 'angle' },
  disk: { soft: 'ratio' },
  star: { points: 'integer', inner: 'ratio' },
  ring: { thick: 'ratio' },
  transform: { angle: 'angle', alpha: 'ratio' },
  random: { seed: 'integer' },
  glow: { radius: 'pixels' },
};
for (const [kind, types] of Object.entries(semantics)) {
  for (const p of library[kind].inputs) {
    if (types[p.key]) p.type = types[p.key];
    if (units[p.type]) p.unit = units[p.type];
  }
}
for (const p of library.attributes.outputs) {
  p.type =
    { index: 'integer', speed: 'speed', x: 'pixels', y: 'pixels', heading: 'angle' }[p.key] ??
    'float';
}
library.measure = math(
  '读取量值',
  [float('x', '输入')],
  '将指定单位的量值读成数值，再用于计算或映射。',
);
library.map.description =
  '输入取 0 到 1，超出范围取端点值。可在参数栏选择目标单位，映射到整数时四舍五入。';
export function checkedValue(p, v) {
  if (p.type === 'color') {
    assert(
      Array.isArray(v) && v.length === 4 && v.every((x) => Number.isFinite(x) && x >= 0 && x <= 1),
      p.name + ' 需要 RGBA 颜色',
    );
    return v;
  }
  assert(numeric.includes(p.type) && Number.isFinite(v), p.name + ' 需要有效数值');
  if (p.type === 'integer') assert(Number.isInteger(v), p.name + ' 必须为整数');
  const lower = Math.max(p.min ?? -1e7, p.type === 'ratio' ? 0 : -1e7),
    upper = Math.min(p.max ?? 1e7, p.type === 'ratio' ? 1 : 1e7);
  assert(v >= lower && v <= upper, p.name + ' 允许范围为 ' + lower + ' … ' + upper);
  return v;
}
export function setValue(n, key, v) {
  const p = inputDef(n, key);
  assert(p && fieldType(p), '此端口不接受手动赋值');
  (n.operation.values ??= {})[key] = clone(checkedValue(p, v));
}
export function assert(check, message = '节点图格式有误') {
  if (!check) throw Error(message);
}
export const target = (node, port) => ({ node, port });
export const edge = (a, b, c, d) => ({ from: target(a, b), to: target(c, d) });
export const wireKey = (e) => e.node + ':' + e.port;
export const internal = (n) => ['inlet', 'outlet', 'display'].includes(n.operation.kind);
export const find = (g, id) => g.nodes.find((n) => n.id === id);
export function describe(op) {
  if (op.kind === 'bundle') return op;
  if (op.kind === 'map' || op.kind === 'measure') {
    const type = op.unit ?? 'float',
      mapping = op.kind === 'map';
    assert(numeric.includes(type), '未知的量值类型');
    const k = mapping ? 'outputs' : 'inputs',
      p = library[op.kind];
    return { ...p, [k]: [port(mapping ? 'value' : 'x', typeLabels[type], type)] };
  }
  if (op.kind === 'inlet') return { name: '外部输入', inputs: [], outputs: op.ports };
  if (op.kind === 'outlet') return { name: '外部输出', outputs: [], inputs: op.ports };
  assert(Object.hasOwn(library, op.kind), '找不到节点类型');
  return library[op.kind];
}
export function ports(op) {
  const { inputs, outputs } = describe(op),
    fmt = (p) => [p.key, p.type, p.name];
  return { inputs: inputs.map(fmt), outputs: outputs.map(fmt) };
}
export const inputDef = (n, k) => describe(n.operation).inputs.find((p) => p.key === k);
export const outputDef = (n, k) => describe(n.operation).outputs.find((p) => p.key === k);
export const value = (n, p) => n.operation.values?.[p.key] ?? p.default;
export const alias = (n) => n.display_name || describe(n.operation).name;
export const unique = (g, base = 'n') => {
  let i = 1;
  while (find(g, base + i)) i++;
  return base + i;
};
export function create(g, kind, position, id = unique(g), values = {}) {
  const operation = typeof kind === 'string' ? { kind, values: clone(values) } : clone(kind);
  const node = { id, position: position.map(Math.round), operation };
  g.nodes.push(node);
  return node;
}
export function blank(name = '未命名粒子图') {
  return { format: 'bae-particle-graph', version: 1, name, nodes: [], connections: [] };
}
export function connect(g, from, to) {
  const start = find(g, from.node),
    end = find(g, to.node);
  const a = start && outputDef(start, from.port),
    b = end && inputDef(end, to.port);
  assert(a && b, '找不到端口');
  assert(
    a.type === b.type,
    '无法连接' +
      typeLabels[a.type] +
      '和' +
      typeLabels[b.type] +
      (a.type === 'float' && numeric.includes(b.type)
        ? '，请用「范围映射」设置目标单位'
        : numeric.includes(a.type) && b.type === 'float'
          ? '，请用「读取量值」转换'
          : ''),
  );
  const prior = g.connections;
  g.connections = prior.filter((e) => wireKey(e.to) !== wireKey(to));
  g.connections.push({ from: clone(from), to: clone(to) });
  try {
    order(g);
  } catch (e) {
    g.connections = prior;
    throw e;
  }
}
export function order(g) {
  const pending = new Map(g.nodes.map((n) => [n.id, []])),
    out = [],
    active = new Set(),
    done = new Set();
  for (const e of g.connections) pending.get(e.to.node).push(e.from.node);
  const visit = (id) => {
    if (done.has(id)) return;
    assert(!active.has(id), '这条连线会形成循环');
    active.add(id);
    for (const source of pending.get(id)) visit(source);
    active.delete(id);
    done.add(id);
    out.push(find(g, id));
  };
  g.nodes.forEach((n) => visit(n.id));
  return out;
}
