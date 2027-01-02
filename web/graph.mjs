import { procedural, fields as fieldPresets, presetOf } from './procedural.mjs';
export { presetOf };

export function blankDocument() {
  const id = [...crypto.getRandomValues(new Uint32Array(2))]
    .map(value => value.toString(16).padStart(8, '0')).join('');
  return {
    format:'baegraph', format_version:1, id:`untitled-${id}`,
    name:'未命名节点图', english_name:'Untitled Graph',
    working_space:'srgb', alpha_mode:'straight',
    nodes:[], connections:[], public_parameters:[],
  };
}

// Empty ordinary graphs contain no executable payload. Their existing v1
// document shape can be saved without treating an incomplete graph as valid.
export function isBlankDocument(g) {
  return g?.format === 'baegraph' && g.format_version === 1 &&
    typeof g.id === 'string' && /^[a-zA-Z0-9_.-]{1,128}$/.test(g.id) &&
    typeof g.name === 'string' && typeof g.english_name === 'string' &&
    !!(g.name.trim() || g.english_name.trim()) &&
    g.name.length <= 256 && g.english_name.length <= 256 &&
    g.working_space === 'srgb' && g.alpha_mode === 'straight' &&
    Object.keys(g).length === 10 &&
    [g.nodes, g.connections, g.public_parameters].every(value =>
      Array.isArray(value) && value.length === 0);
}

export const templates = {
  'procedural-field': '波纹点阵 · 程序化',
  'local-fields': '局部场 · 圆形与线性',
  'tidal-light': '流光环',
  dusk: '暮光渐变',
  'prism-dial': '棱镜旋钮 · WGSL',
  'camera-target': '摄影机追踪标记 · 增强版',
  'camera-grid': '摄影机透视网格 · 增强版',
  'camera-pulse': '日蚀扫描波 · 增强版',
  'pulse-ports': '脉冲光环 · WGSL',
  aurora: '极光 · WGSL',
  'compact-gradient': '三节点渐变',
  'published-gradient': '可调渐变',
  'time-mix': '时间混色',
  ripples: '光波',
  wave: '波浪扭曲',
  'uv-mapping': 'UV 变换',
  'uv-gradient': 'UV 分量渐变',
  'image-invert': '图像反相',
  'solid-color': '纯色',
};
export const labels = {
  wgsl: 'WGSL 表达式',
  uv: 'UV 坐标',
  position: '像素位置',
  resolution: '分辨率',
  camera: '合成摄影机',
  project_point: '投影点',
  time: '时间',
  frame_index: '帧序号',
  float: '数值',
  vec2: '二维向量',
  vec3: '三维向量',
  color: '颜色',
  gradient: '渐变',
  image: '输入图像',
  sample_image: '图像采样',
  uv_mapping: 'UV 变换',
  combine_vec2: '合并 XY',
  combine_vec3: '合并 XYZ',
  combine_color: '合并颜色',
  split_vec2: '分离 XY',
  split_vec3: '分离 XYZ',
  split_color: '分离颜色',
  splat: '扩展向量',
  color_output: '颜色输出',
  mix: '颜色混合',
  invert: '反相',
  screen: '滤色',
  srgb_encode: 'sRGB 编码',
  srgb_decode: 'sRGB 解码',
  add: '相加',
  subtract: '相减',
  multiply: '相乘',
  divide: '相除',
  min: '最小值',
  max: '最大值',
  abs: '绝对值',
  sin: '正弦',
  cos: '余弦',
  sqrt: '平方根',
  floor: '向下取整',
  fract: '小数部分',
  clamp: '限制范围',
  lerp: '线性插值',
  smoothstep: '平滑过渡',
  dot: '点积',
  length: '长度',
  normalize: '归一化',
  modulo: '取模',
};
export const fields = {
  a: ['起始颜色', 'Start Color', 'color', [0, 1]],
  b: ['结束颜色', 'End Color', 'color', [0, 1]],
  start: ['起点', 'Start Point', 'vec2', [-1e6, 1e6]],
  end: ['终点', 'End Point', 'vec2', [-1e6, 1e6]],
  falloff: ['衰减', 'Falloff', 'float', [0.001, 1000]],
};
export const mapping = { translation: [0, 0], rotation: 0, scale: [1, 1], pivot: [0.5, 0.5] };
const defaults = {
  a: [1, 0.42, 0.22, 1],
  b: [0.13, 0.22, 0.92, 1],
  start: [0, 0.5],
  end: [1, 0.5],
  falloff: 1,
};
export function title(op) {
  if (op.kind === 'wgsl' && op.outputs?.length) return presetOf(op)?.name ?? 'WGSL 自定义端口';
  if (op.kind === 'wgsl' && op.input) return 'WGSL 滤镜';
  if (op.kind === 'color_math' && op.operation === 'multiply') return '颜色正片叠底';
  return labels[op.operation || op.kind];
}
export const catalog = [
  ...procedural.map((p) => p.operation),
  ...fieldPresets.map((p) => p.operation),
  {
    kind: 'wgsl',
    inputs: [
      {
        key: 'rate',
        type: 'float',
        name: '速度',
        english_name: 'Speed',
        default: 1,
        range: [0, 6],
      },
    ],
    outputs: [
      { key: 'color', type: 'color', expression: 'vec4f(uv, 0.5 + 0.5 * sin(time * rate), 1.0)' },
    ],
  },
  { kind: 'wgsl', input: false, expression: 'vec4f(uv, 0.5 + 0.5 * sin(time), 1.0)' },
  {
    kind: 'wgsl',
    input: true,
    expression: 'vec4f(color.rgb * (0.7 + 0.3 * cos(time + uv.x * 8.0)), color.a)',
  },
  ...[
    'uv',
    'position',
    'resolution',
    'camera',
    'project_point',
    'time',
    'frame_index',
    'image',
    'uv_mapping',
    'color_output',
    'combine_color',
    'split_color',
    'combine_vec2',
    'combine_vec3',
    'split_vec2',
    'split_vec3',
  ].map((kind) => ({ kind })),
  { kind: 'gradient', mode: 'linear' },
  { kind: 'sample_image', coordinates: 'uv' },
  ...Object.entries({ float: 1, vec2: [0, 0], vec3: [0, 0, 0], color: [0.1, 0.5, 1, 1] }).map(
    ([kind, value]) => ({ kind, value }),
  ),
  ...['mix', 'invert', 'multiply', 'screen', 'srgb_encode', 'srgb_decode'].map((operation) => ({
    kind: 'color_math',
    operation,
  })),
  ...[
    'add',
    'subtract',
    'multiply',
    'divide',
    'min',
    'max',
    'abs',
    'sin',
    'cos',
    'sqrt',
    'floor',
    'fract',
    'clamp',
    'lerp',
    'smoothstep',
    'dot',
    'length',
    'normalize',
    'modulo',
  ].map((operation) => ({
    kind: 'math',
    operation,
    value_type: ['dot', 'length', 'normalize'].includes(operation) ? 'vec2' : 'float',
  })),
  { kind: 'splat', value_type: 'vec2' },
];
catalog.find((o) => o.kind === 'image').source = 'input';
export const visible = (g) => g.nodes.filter((n) => n.operation.kind !== 'parameter');
export function node(g, id) {
  const n = g.nodes.find((n) => n.id === id && n.operation.kind !== 'parameter');
  if (!n) throw Error('找不到节点 ' + id);
  return n;
}
export function unique(g, base) {
  let id = base,
    i = 1;
  while (g.nodes.some((n) => n.id === id)) id = base + '_' + i++;
  return id;
}
export function updateVersion(g, op) {
  if (
    ['camera', 'project_point'].includes(op.kind) ||
    [...(op.inputs ?? []), ...(op.outputs ?? [])].some((p) => p.type === 'mat4')
  )
    g.format_version = Math.max(g.format_version, 6);
  else if (op.kind === 'wgsl')
    g.format_version = Math.max(g.format_version, op.outputs?.length ? 5 : 4);
  else if (['uv_mapping', 'gradient'].includes(op.kind))
    g.format_version = Math.max(2, g.format_version);
}
export function canCreate(g, operation) {
  return operation.kind !== 'parameter' &&
    (!['gradient', 'color_output'].includes(operation.kind) ||
      !g.nodes.some(n => n.operation.kind === operation.kind));
}

export function create(g, operation, position, id) {
  const preset = presetOf(operation);
  if (id === undefined) id = unique(g, preset?.id ?? operation.kind);
  if (operation.kind === 'parameter') throw Error('请通过 parameter_publish 公开参数');
  if (
    typeof id !== 'string' ||
    !/^[a-zA-Z0-9_.-]{1,128}$/.test(id) ||
    g.nodes.some((n) => n.id === id)
  )
    throw Error('节点 ID 无效或重复');
  if (!canCreate(g, operation))
    throw Error('当前仅支持一个渐变和一个颜色输出');
  const n = { id, version: 1, operation: structuredClone(operation), position };
  if (preset) n.display_name = preset.name;
  updateVersion(g, operation);
  if (operation.kind === 'gradient')
    n.input_defaults = Object.fromEntries(
      Object.entries(defaults).map(([k, v]) => [
        k,
        { type: fields[k][2], value: structuredClone(v) },
      ]),
    );
  g.nodes.push(n);
  return id;
}
export function setValue(g, id, key, value) {
  const n = node(g, id),
    op = n.operation;
  if (op.kind === 'wgsl' && op.outputs?.length) {
    const port = op.inputs?.find((p) => p.key === key);
    if (!port) throw Error('WGSL 输入不存在');
    port.default = value;
  } else if (key === 'expression' && op.kind === 'wgsl') op.expression = value;
  else if (key === 'value' && Object.hasOwn(op, 'value')) op.value = value;
  else if (key === 'mode' && op.kind === 'gradient') op.mode = value;
  else if (key === 'coordinates' && op.kind === 'sample_image') op.coordinates = value;
  else if (key === 'value_type' && ['math', 'splat'].includes(op.kind)) op.value_type = value;
  else if (op.kind === 'gradient' && Object.hasOwn(fields, key)) {
    n.input_defaults[key].value = value;
    const p = g.public_parameters.find((p) => p.id === key);
    if (p) p.default = components(value);
  } else if (op.kind === 'uv_mapping' && Object.hasOwn(mapping, key)) {
    g.format_version = Math.max(2, g.format_version);
    (n.input_defaults ??= {})[key] = { type: key === 'rotation' ? 'float' : 'vec2', value };
  } else throw Error('该节点没有此属性');
}
const components = (v) => [...[v].flat(), 0, 0, 0].slice(0, 4);
export function publish(g, key, enabled) {
  const n = g.nodes.find((n) => n.operation.kind === 'gradient');
  if (!n || !Object.hasOwn(fields, key) || typeof enabled !== 'boolean')
    throw Error('请选择有效的渐变参数');
  if (g.public_parameters.some((p) => p.id === key) === enabled) return;
  if (!enabled) {
    const ids = new Set(
      g.nodes
        .filter((n) => n.operation.kind === 'parameter' && n.operation.parameter === key)
        .map((n) => n.id),
    );
    g.nodes = g.nodes.filter((n) => !ids.has(n.id));
    g.connections = g.connections.filter((c) => !ids.has(c.from.node));
    g.public_parameters = g.public_parameters.filter((p) => p.id !== key);
    return;
  }
  const [name, english_name, value_type, [min, max]] = fields[key];
  g.public_parameters.push({
    id: key,
    name,
    english_name,
    value_type,
    min,
    max,
    default: components(n.input_defaults[key].value),
    step: 0.001,
    animatable: true,
    units: '',
  });
  const id = unique(g, 'public_' + key);
  g.nodes.push({
    id,
    version: 1,
    position: [n.position[0] - 240, n.position[1] + 100 * g.public_parameters.length],
    operation: { kind: 'parameter', parameter: key },
  });
  g.connections.push({ from: { node: id, port: 'value' }, to: { node: n.id, port: key } });
}
export function remove(project, id) {
  const g = project.graph;
  if (node(g, id).operation.kind === 'gradient')
    for (const key of Object.keys(fields)) publish(g, key, false);
  g.connections = g.connections.filter((c) => c.from.node !== id && c.to.node !== id);
  g.nodes = g.nodes.filter((n) => n.id !== id);
  if (project.options.controls)
    project.options.controls = project.options.controls.filter((c) => c.node !== id);
}
// A page-local clipboard mirrors desktop fragments. The original node IDs
// and native/plugin parameter numbers belong to the source graph.
export function fragment(g, ids) {
  const chosen = new Set(ids);
  const nodes = visible(g).filter((n) => chosen.has(n.id));
  if (!nodes.length) throw Error('请选择要复制的节点');
  if (nodes.some((n) => n.operation.kind === 'color_output'))
    throw Error('颜色输出不能复制，请把它移出选区');
  const connections = g.connections.filter(
    ({ from, to }) => chosen.has(from.node) && chosen.has(to.node),
  );
  return structuredClone({ nodes, connections });
}
export function paste({ graph: g, options }, part, dy) {
  const { nodes, connections } = structuredClone(part);
  const used = new Set([
    ...g.nodes.map((n) => n.id),
    ...(options.wgsl_ids ?? []).map((v) => v.node),
  ]);
  const ids = new Map();
  let serial = 0;
  for (const n of nodes) {
    const op = n.operation;
    let id;
    do id = op.kind + '_' + ++serial;
    while (used.has(id));
    used.add(id);
    ids.set(n.id, id);
    if (op.kind === 'wgsl') for (const param of op.inputs ?? []) delete param.id;
    const position = [n.position[0], n.position[1] + dy];
    create(g, op, position, id);
    Object.assign(g.nodes.at(-1), n, { id, position });
  }
  for (const edge of connections) {
    edge.from.node = ids.get(edge.from.node);
    edge.to.node = ids.get(edge.to.node);
    g.connections.push(edge);
  }
  return [...ids.values()];
}
export function connect(g, from, to) {
  node(g, from.node);
  node(g, to.node);
  g.connections = g.connections.filter((c) => c.to.node !== to.node || c.to.port !== to.port);
  g.connections.push({ from, to });
}
export function checkDraft(g, ports) {
  if (
    g.nodes.length > 512 ||
    g.connections.length > 4096 ||
    new TextEncoder().encode(JSON.stringify(g)).length > 262144
  )
    throw Error('节点图过大');
  const io = new Map(),
    out = new Map(),
    incoming = new Set();
  for (const n of visible(g)) {
    if (
      !Array.isArray(n.position) ||
      n.position.length !== 2 ||
      !n.position.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e7)
    )
      throw Error('无效的节点位置');
    io.set(n.id, ports(n.operation));
    out.set(n.id, []);
    const defs = n.operation.kind === 'gradient' ? defaults : mapping;
    for (const [key, input] of Object.entries(n.input_defaults || {})) {
      const v = input.value,
        expect = defs[key];
      if (
        Array.isArray(expect)
          ? !Array.isArray(v) || v.length !== expect.length
          : typeof v !== 'number'
      )
        throw Error('无效的参数维度');
      if (![v].flat().every((x) => Number.isFinite(x) && Math.abs(x) <= 1e7))
        throw Error('无效的数值');
    }
  }
  for (const { from, to } of g.connections) {
    if (!io.has(from.node)) continue;
    const a = io.get(from.node).outputs.find(([k]) => k === from.port),
      b = io.get(to.node)?.inputs.find(([k]) => k === to.port);
    if (!a || !b || a[1] !== b[1]) throw Error('端口不存在或类型不匹配');
    out.get(from.node).push(to.node);
    incoming.add(to.node + ':' + to.port);
  }
  const seen = new Set(),
    path = new Set();
  function visit(id) {
    if (path.has(id)) throw Error('不能形成循环连接');
    if (seen.has(id)) return;
    path.add(id);
    for (const next of out.get(id)) visit(next);
    path.delete(id);
    seen.add(id);
  }
  for (const id of io.keys()) visit(id);
  if (!g.nodes.some((n) => n.operation.kind === 'color_output')) return '请添加颜色输出';
  for (const n of visible(g)) {
    for (const [k] of io.get(n.id).inputs)
      if (
        !incoming.has(n.id + ':' + k) &&
        !(
          n.operation.kind === 'wgsl' &&
          n.operation.inputs?.some((p) => p.key === k && p.default != null)
        ) &&
        !(n.operation.kind === 'uv_mapping' && k !== 'coordinate')
      )
        return `等待连接 ${n.id} · ${k}`;
    if (!out.get(n.id).length && n.operation.kind !== 'color_output')
      return `节点 ${n.id} 尚未连接到输出`;
  }
  return '';
}
export async function loadTemplate(key) {
  if (!Object.hasOwn(templates, key)) throw Error('未知模板');
  const fetchJson = async (file) => {
    const r = await fetch('./graphs/' + file);
    if (!r.ok) throw Error('加载示例失败');
    return r.json();
  };
  const graph = await fetchJson((key === 'dusk' ? 'compact-gradient' : key) + '.baegraph');
  const options = ['time-mix', 'prism-dial', 'pulse-ports', 'procedural-field', 'local-fields'].includes(key)
    ? await fetchJson(key + '.export.json')
    : {};
  if (key === 'dusk') {
    Object.assign(graph, { name: templates.dusk, english_name: 'Dusk', id: 'dusk' });
    const grad = node(graph, 'gradient');
    grad.position = [238, 0];
    grad.operation.mode = 'radial';
    for (const [key, v] of Object.entries({
      start: [0.28, 0.82],
      end: [1, 0.25],
      a: [1, 0.56, 0.22, 1],
      b: [0.09, 0.14, 0.69, 1],
      falloff: 0.78,
    }))
      setValue(graph, 'gradient', key, v);
    node(graph, 'output').position = [744, 110];
    create(graph, { kind: 'color', value: [0.97, 0.14, 0.36, 1] }, [238, 235], 'tint');
    create(graph, { kind: 'time' }, [0, 380]);
    create(graph, { kind: 'math', operation: 'sin', value_type: 'float' }, [238, 380], 'pulse');
    create(graph, { kind: 'color_math', operation: 'mix' }, [492, 110], 'mix');
    for (const [a, b, c, d] of [
      ['gradient', 'color', 'mix', 'a'],
      ['tint', 'value', 'mix', 'b'],
      ['time', 'value', 'pulse', 'value'],
      ['pulse', 'value', 'mix', 'factor'],
      ['mix', 'color', 'output', 'color'],
    ])
      connect(graph, { node: a, port: b }, { node: c, port: d });
    for (const key of ['a', 'b']) publish(graph, key, true);
  }
  if (key.startsWith('camera-')) {
    // The bundled project places its marker farther behind the target.
    if (key === 'camera-target') setValue(graph, 'target', 'offset', [0, 0, 620]);
    return { graph, options, camera: { mode: key.slice(7) } };
  }
  return { graph, options };
}
