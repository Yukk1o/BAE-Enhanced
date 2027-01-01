// These are ordinary v5 graph operations. A saved graph needs no preset registry.
const wire = (key, type = 'float') => ({ key, type });
const slider = (key, name, english_name, value, min, max) => ({
  key, name, english_name, type: 'float', default: value, range: [min, max],
});
const color = (key, name, english_name, value) => ({
  key, name, english_name, type: 'color', default: [...value, 1],
});
const out = (key, type, expression) => ({ key, type, expression });
const preset = (id, name, inputs, outputs) => ({
  id, name, group: 'procedural', operation: { kind: 'wgsl', inputs, outputs },
});

// Center the grid on the layer, even for fractional rows and portrait footage.
const density = 'clamp(round(columns), 1.0, 256.0)';
const point = `((uv - 0.5) * size / max(size.x, 1.0) * ${density})`;
const cell = `floor(${point} + 0.5)`;
// Keep subpixel coordinates and the animated radius consistent when the
// renderer switches between constant-folded and uniform-backed inputs.
const subcell = (value) => `round((${value}) * 4096.0) / 4096.0`;
// Reduce to 12 bits before squaring. Integer products remain exact in f32.
const hash = 'fract((dot(round(cell), vec2f(127.0, 311.0)) + round(seed) * 73.0) / 4096.0)';
const radius = subcell('clamp(peak, 0.0, 0.48) * (0.15 + 0.85 * saturate(level))');
const band = `abs(length(local) - ${radius})`;
export const procedural = [
  preset('grid', '网格坐标', [
    wire('size', 'vec2'),
    slider('columns', '列数', 'Columns', 32, 1, 256),
  ], [
    out('local', 'vec2', subcell(`fract(${point} + 0.5) - 0.5`)),
    out('cell', 'vec2', cell),
    out('distance', 'float', `length(${cell})`),
  ]),
  preset('random', '逐格随机', [
    wire('cell', 'vec2'),
    slider('seed', '种子', 'Seed', 7, 0, 4095),
  ], [
    out('value', 'float', `fract(${hash} * (${hash} * 4096.0 + 0.5))`),
  ]),
  preset('wave', '径向波动', [
    wire('distance'),
    { key: 'offset', type: 'float', default: 0, expose: false },
    slider('rate', '频率', 'Frequency', 0.36, -4, 4),
    slider('period', '波长', 'Wavelength', 10, 1, 80),
    slider('jitter', '错相', 'Phase scatter', 0.19, 0, 1),
  ], [
    out('level', 'float', subcell(
      '0.5 + 0.5 * cos(6.2831853 * (time * rate - distance / max(period, 1.0) + offset * jitter))')),
  ]),
  preset('ring', '圆环遮罩', [
    wire('local', 'vec2'),
    wire('level'),
    slider('peak', '最大半径', 'Peak radius', 0.39, 0, 0.48),
    slider('width', '环宽', 'Band width', 0.14, 0.01, 0.5),
    slider('softness', '羽化', 'Feather', 0.037, 0.001, 0.25),
  ], [
    out('mask', 'float',
      `1.0 - smoothstep(width * 0.5, width * 0.5 + max(softness, 0.001), ${band})`),
  ]),
  preset('palette', '双色映射', [
    wire('mask'),
    wire('level'),
    color('ink', '底色', 'Background', [0.028, 0.049, 0.12]),
    color('low', '低值颜色', 'Low color', [0.16, 0.78, 0.96]),
    color('high', '高值颜色', 'High color', [1, 0.41, 0.22]),
  ], [
    out('color', 'color', 'mix(ink, mix(low, high, saturate(level)), saturate(mask))'),
  ]),
];

// Coordinates and handles are normalized. Measure both axes in layer pixels.
const handle = (key, name, english_name, ...value) => ({
  key, name, english_name, type: 'vec2', default: value,
});
const spatial = () => [wire('point', 'vec2'), wire('size', 'vec2')];
const axis = '((end - start) * size)';
const normalized = 'saturate((field - low) * (2.0 * step(low, high) - 1.0) / max(abs(high - low), 0.000001))';
export const fields = [
  preset('radial', '圆形场', [
    ...spatial(), handle('focus', '中心', 'Focus', 0.57, 0.45),
    slider('radius', '半径（像素）', 'Radius (px)', 330, 0, 4096),
  ], [
    out('weight', 'float', '1.0 - smoothstep(0.0, max(radius, 0.00001), length((point - focus) * size))'),
  ]),
  preset('linear', '线性场', [
    ...spatial(), handle('start', '起点', 'Start', 0.27, 0.72),
    handle('end', '终点', 'End', 0.68, 0.29),
  ], [
    out('weight', 'float', `saturate(dot((point - start) * size, ${axis}) / max(dot(${axis}, ${axis}), 0.00000001))`),
  ]),
  preset('field_mix', '混合场', [wire('a'), wire('b')], [
    out('multiply', 'float', 'saturate(a * b)'),
    out('union', 'float', 'saturate(max(a, b))'),
    out('subtract', 'float', 'saturate(a - b)'),
    out('add', 'float', 'saturate(a + b)'),
    out('minimum', 'float', 'saturate(min(a, b))'),
  ]),
  preset('remap', '场重映射', [
    wire('field'),
    slider('low', '输入下限', 'Input low', 0.025, 0, 1),
    slider('high', '输入上限', 'Input high', 0.76, 0, 1),
    slider('out_low', '输出起点', 'Output start', 0, 0, 1),
    slider('out_high', '输出终点', 'Output end', 1, 0, 1),
  ], [
    out('smooth', 'float', `saturate(mix(out_low, out_high, smoothstep(0.0, 1.0, ${normalized})))`),
    out('linear', 'float', `saturate(mix(out_low, out_high, ${normalized}))`),
  ]),
  preset('local_tint', '局部着色', [
    wire('field'),
    color('source', '原色', 'Source', [0.065, 0.19, 0.36]),
    color('tint', '目标色', 'Tint', [1, 0.36, 0.16]),
    slider('strength', '强度', 'Strength', 1, 0, 1),
  ], [
    out('color', 'color', 'vec4f(mix(source.rgb, tint.rgb, saturate(field * strength * tint.a)), source.a)'),
    out('matte', 'color', 'vec4f(vec3f(saturate(field)), 1.0)'),
  ]),
].map((p) => ({ ...p, group: 'field' }));

// The picker passes references, while WebMCP passes a JSON copy of the operation.
export function presetOf(op) {
  if (op.kind !== 'wgsl' || !op.outputs?.length) return;
  return [...procedural, ...fields].find((p) => p.operation === op ||
    (p.operation.outputs[0].key === op.outputs[0]?.key &&
      JSON.stringify(p.operation) === JSON.stringify(op)));
}
