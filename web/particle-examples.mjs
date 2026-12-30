import { blank, create, edge } from './particle-graph.mjs';
import { pack, planBundle, checkGraph } from './particle-bundle.mjs';
// Examples use the same base nodes, graph operations and package format as the editor.
function builder(name) {
  const g = blank(name);
  const add = (id, kind, x, y, values = {}) => create(g, kind, [x, y], id, values);
  const link = (a, p, b, q = p) => g.connections.push(edge(a, p, b, q));
  function group(ids, name, icon, expose) {
    const plan = planBundle(g, ids);
    for (const d of plan.inputs) {
      const dest = d.targets[0],
        label = expose[dest.node + '.' + dest.port];
      d.enabled = !!label || d.required;
      if (label) d.pin.name = label;
    }
    const result = plan.outputs.filter((out) => out.required);
    if (result.length === 1)
      result[0].pin.name = result[0].pin.type === 'instance' ? '实例' : '粒子流';
    return pack(g, plan, { name, icon });
  }
  return { g, add, link, group };
}
export function stardust() {
  const { g, add, link, group } = builder('流光星尘');
  add('emit', 'source', 0, 0, { rate: 142, life: 3.6, x: -314, y: 72, radius: 18 });
  add('launch', 'launch', 0, 0, { angle: -29, speed: 181, spread: 48 });
  add('wind', 'scatter', 265, 0, { force: 136, frequency: 0.73 });
  add('turn', 'vortex', 530, 0, { turn: 16 });
  add('draw', 'render', 548, 0, { fade: 0.32 });
  add('glow', 'glow', 819, 0, { radius: 7, gain: 1.85 });
  add('final', 'display', 1078, 0);
  link('emit', 'particles', 'launch');
  link('launch', 'particles', 'wind');
  link('wind', 'particles', 'turn');
  link('turn', 'particles', 'draw');
  link('draw', 'image', 'glow');
  link('glow', 'image', 'final');
  const motion = group(['launch', 'wind', 'turn'], '弧形轨迹', 'motion', {
    'launch.speed': '初速度',
    'launch.spread': '张角',
    'turn.turn': '旋转速度',
  });
  motion.position = [267, 0];
  add('pick', 'random', 0, 79, { seed: 12 });
  add('tint', 'blend', 247, 59, { a: [0.18, 0.64, 1, 1], b: [0.99, 0.46, 0.21, 1] });
  add('base', 'disk', 518, 0, { soft: 1 });
  add('tip', 'star', 518, 183, { inner: 0.21, points: 4 });
  add('adjust', 'transform', 788, 147, { scale: 0.67, angle: 15 });
  add('both', 'stack', 1057, 0);
  link('pick', 'value', 'tint', 'factor');
  link('tint', 'color', 'tip', 'tint');
  link('tint', 'color', 'base', 'tint');
  link('tip', 'instance', 'adjust');
  link('base', 'instance', 'both', 'a');
  link('adjust', 'instance', 'both', 'b');
  link('both', 'instance', 'draw');
  const star = group(['pick', 'tint', 'tip', 'base', 'both', 'adjust'], '星芒', 'star', {
    'tint.a': '冷色',
    'tint.b': '暖色',
    'tip.points': '角数',
    'tip.inner': '内径',
    'adjust.angle': '旋转',
  });
  star.position = [267, 177];
  const positions = {
    pick: [0, -100],
    tint: [238, -76],
    base: [478, -135],
    tip: [478, 114],
    adjust: [715, 247],
    both: [954, 6],
    inlet1: [0, 108],
    outlet1: [1191, 6],
  };
  for (const n of star.operation.body.nodes) n.position = positions[n.id] ?? n.position;
  add('random', 'random', 0, 385, { seed: 64 });
  add('size', 'map', 267, 385, { low: 2, high: 26 }).operation.unit = 'pixels';
  link('random', 'value', 'size', 'x');
  link('size', 'value', 'draw', 'size');
  return checkGraph(g);
}
export function constellations() {
  const { g, add, link } = builder('自选实例');
  add('emit', 'source', 0, 0, { rate: 52, life: 3.1, radius: 20 });
  add('launch', 'launch', 251, 0, { speed: 100 });
  add('ring', 'ring', 0, 220, { tint: [0.2, 0.84, 1, 1], thick: 0.12 });
  add('star', 'star', 0, 395, { points: 5, inner: 0.44 });
  add('chance', 'random', 0, 575);
  add('pick', 'switch_shape', 251, 292);
  add('draw', 'render', 520, 0, { size: 19 });
  add('final', 'display', 780, 0);
  link('emit', 'particles', 'launch');
  link('launch', 'particles', 'draw');
  link('ring', 'instance', 'pick', 'a');
  link('star', 'instance', 'pick', 'b');
  link('chance', 'value', 'pick', 'select');
  link('pick', 'instance', 'draw');
  link('draw', 'image', 'final');
  return checkGraph(g);
}
