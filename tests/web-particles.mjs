import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blank,
  clone,
  connect,
  create,
  edge,
  find,
  order,
  setValue,
} from '../web/particle-graph.mjs';
import {
  bundleFile,
  checkGraph,
  editInterface,
  insertCopies,
  limits,
  pack,
  planBundle,
  portSpec,
  readFile,
  typeId,
  unpack,
  withLibrary,
} from '../web/particle-bundle.mjs';
import { compileGraph, simulation } from '../web/particle-simulation.mjs';
import { stardust, constellations } from '../web/particle-examples.mjs';
import { columns } from '../web/canvas.mjs';
import { symbol } from '../web/particle-icons.mjs';

const link = (g, ...args) => {
  const e = edge(...args);
  connect(g, e.from, e.to);
};
function falling() {
  const g = blank('测试');
  for (const kind of ['source', 'launch', 'force', 'render', 'star']) create(g, kind, [0, 0], kind);
  for (const [a, b] of [
    ['source', 'launch'],
    ['launch', 'force'],
    ['force', 'render'],
  ])
    link(g, a, 'particles', b, 'particles');
  link(g, 'star', 'instance', 'render', 'instance');
  const set = (id, k, v) => setValue(find(g, id), k, v);
  set('source', 'rate', 30);
  set('source', 'radius', 0);
  set('launch', 'angle', 0);
  set('launch', 'speed', 60);
  set('launch', 'spread', 0);
  set('force', 'y', 30);
  return checkGraph(g);
}
const program = (g) => {
  const root = compileGraph(g).image;
  return (root.kind === 'glow' ? root.i.image : root).i.particles;
};
const particles = (g, t = 30) => simulation().sample(program(g), t);
test('fixed steps, initial velocity, gravity and random access', () => {
  const g = falling(),
    s = simulation(),
    p = program(g);
  assert.equal(s.sample(p, 0).length, 0);
  const first = clone(s.sample(p, 30));
  assert.equal(first.length, 30);
  assert.equal(first[0].x, 60);
  assert.ok(Math.abs(first[0].y - 15.5) < 1e-9);
  assert.equal(first[0].vy, 30);
  assert.equal(new Set(first.map((p) => p.id)).size, 30);
  assert.equal(s.sample(p, 91).length, 89);
  assert.deepEqual(s.sample(p, 30), first);
  const a = stardust(),
    b = clone(a);
  assert.deepEqual(particles(a, 45), particles(b, 45));
  const state = simulation(),
    branch = program(a);
  for (const f of [18, 59, 12, 45]) state.sample(branch, f);
  assert.deepEqual(state.sample(branch, 45), particles(a, 45));
});
test('nested motion and an instance can be packaged, edited, and unpacked with stable particles', () => {
  const g = falling(),
    baseline = particles(g),
    plan = planBundle(g, ['launch', 'force']);
  const speed = plan.inputs.find((p) => p.pin.type === 'speed');
  speed.enabled = true;
  speed.pin.name = '出发速度';
  const m = pack(g, plan, { name: '运动' });
  assert.deepEqual(particles(g), baseline);
  assert.equal(m.operation.inputs.length, 2);
  const copied = insertCopies(g, [m], []).get(m.id);
  setValue(find(g, copied), speed.pin.key, 15);
  assert.deepEqual(particles(g), baseline);
  const nest = pack(g, planBundle(g, [m.id, 'star']), { name: '一组' });
  assert.equal(nest.operation.outputs.length, 2);
  assert.deepEqual(particles(g), baseline);
  const ids = unpack(g, nest.id);
  const inner = ids.find((id) => find(g, id).operation.kind === 'bundle');
  setValue(find(g, inner), speed.pin.key, 45);
  const changed = particles(g);
  assert.equal(changed[0].x, 45);
  unpack(g, inner);
  assert.deepEqual(particles(g), changed);
  assert.equal(find(g, copied).operation.values[speed.pin.key], 15);
});
test('one upstream feeds multiple internal ports, one result feeds two consumers', () => {
  const g = blank();
  for (const k of ['scalar', 'add', 'multiply', 'sine']) create(g, k, [0, 0], k);
  link(g, 'scalar', 'value', 'add', 'a');
  link(g, 'scalar', 'value', 'add', 'b');
  link(g, 'add', 'value', 'multiply', 'a');
  link(g, 'add', 'value', 'sine', 'phase');
  const a = pack(g, planBundle(g, ['add']));
  assert.equal(a.operation.inputs.length, 1);
  assert.equal(a.operation.outputs.length, 1);
  assert.equal(g.connections.length, 3);
  const id = unpack(g, a.id)[0];
  assert.equal(g.connections.filter((e) => e.to.node === id).length, 2);
  assert.equal(g.connections.filter((e) => e.from.node === id).length, 2);
  checkGraph(g);
});
test('a bad type, a cycle or a non-contiguous selection never replaces valid edges', () => {
  const g = falling(),
    before = clone(g);
  assert.throws(() => link(g, 'source', 'particles', 'render', 'instance'), /无法连接/);
  assert.throws(() => link(g, 'force', 'particles', 'launch', 'particles'), /循环/);
  assert.throws(() => pack(g, planBundle(g, ['source', 'force'])), /中间节点/);
  assert.deepEqual(g, before);
  const star = find(g, 'star');
  assert.throws(() => setValue(star, 'points', 3.5), /整数/);
  assert.throws(() => setValue(star, 'inner', 2), /范围/);
  assert.throws(() => setValue(star, 'width', NaN), /数值/);
});
test('per-particle fields, units and frame-only controls are checked through nested nodes', () => {
  const g = falling();
  create(g, 'random', [0, 0], 'rand');
  const range = create(g, 'map', [0, 0], 'range', { low: 8, high: 28 });
  link(g, 'rand', 'value', 'range', 'x');
  assert.throws(() => link(g, 'range', 'value', 'render', 'size'), /范围映射/);
  range.operation.unit = 'pixels';
  link(g, 'range', 'value', 'render', 'size');
  const size = compileGraph(g).image.i.size,
    values = particles(g).map((p) => size({ t: 1, p }));
  assert.ok(new Set(values).size > 10 && values.every((x) => x >= 8 && x <= 28));
  g.connections = g.connections.filter((e) => e.to.port !== 'size');
  range.operation.unit = 'rate';
  link(g, 'range', 'value', 'source', 'rate');
  pack(g, planBundle(g, ['rand', 'range']), { name: '随机量' });
  assert.throws(() => compileGraph(g), /逐粒子/);
});

test('bound types survive custom names, free ports, editing and package import', () => {
  const g = constellations(),
    plan = planBundle(g, ['ring', 'star', 'chance', 'pick']);
  const color = plan.inputs.find((s) => s.pin.type === 'color');
  color.enabled = true;
  color.pin.name = '圆环色';
  const group = pack(g, plan, {
    name: '双生',
    icon: 'instance',
    typeId: typeId('demo.flares', '双生'),
  });
  const op = group.operation;
  const advanced = {
    ...op,
    inputs: [...op.inputs, portSpec('倾斜', 'angle', 'angle', true)],
    outputs: [...op.outputs, portSpec('颜色样本', 'color', 'sample', false)],
  };
  const n = editInterface(g, group.id, advanced),
    inside = n.operation.body;
  const [entry, exit] = ['inlet', 'outlet'].map((k) =>
    inside.nodes.find((n) => n.operation.kind === k),
  );
  link(inside, entry.id, color.pin.key, exit.id, 'sample');
  const result = compileGraph(g, { node: n.id, port: 'sample' }).selected;
  assert.equal(result.type, 'color');
  assert.deepEqual(result.v({ t: 0 }), color.pin.default);
  const file = readFile(JSON.stringify(bundleFile(n.operation)));
  assert.deepEqual(file.node, n.operation);
  assert.throws(() => editInterface(g, n.id, { ...n.operation, inputs: [] }), /断开/);
  const wrong = clone(n.operation);
  wrong.inputs[0].type = 'pixels';
  assert.throws(() => editInterface(g, n.id, wrong), /不能直接修改类型/);
});
test('plugin namespaces, icons and local snapshots', () => {
  const op = stardust().nodes.find((n) => n.operation.icon === 'star').operation;
  op.typeId = typeId(' demo.spark ', '星芒');
  assert.equal(op.typeId, 'demo.spark:星芒');
  assert.equal(typeId('demo', 'e\u0301'), 'demo:é');
  for (const invalid of ['a:b', '', '品牌：模块']) assert.throws(() => typeId(invalid, '星芒'));
  const saved = withLibrary([], op);
  assert.equal(withLibrary(saved, op), saved);
  op.name = '不同显示名';
  assert.notEqual(saved[0].name, op.name);
  assert.throws(() => withLibrary(saved, op), /其他定义/);
  op.typeId = typeId('demo.light', '星芒');
  assert.equal(withLibrary(saved, op).length, 2);
  assert.equal(symbol('future_icon'), symbol('group'));
  assert.equal(symbol('<mark>'), symbol('group'));
});
test('file validation rejects incomplete data, unsupported ops, foreign images and duplicate keys', () => {
  const g = stardust(),
    snapshot = clone(g);
  for (const damage of [
    (g) => (g.version = 2),
    (g) => (g.nodes[0].operation.kind = 'unavailable'),
    (g) => (g.nodes[1].id = g.nodes[0].id),
    (g) => g.connections.push(g.connections[0]),
    (g) => (g.connections[0].from.port = 'removed'),
    (g) => (g.nodes.find((n) => n.operation.icon === 'star').operation.inputs[0].type = 'integer'),
    (g) => create(g, { kind: 'bitmap', image: 'https://example.invalid/test.png' }, [0, 0]),
    (g) => g.nodes.find((n) => n.operation.kind === 'bundle').operation.body.nodes.pop(),
  ]) {
    const copy = clone(g);
    damage(copy);
    assert.throws(() => readFile(JSON.stringify(copy)));
  }
  assert.deepEqual(g, snapshot);
  const large = blank();
  for (let j = 0; j <= limits.nodes; j++) create(large, 'clock', [0, 0], 'test' + j);
  assert.throws(() => checkGraph(large), /预算/);
});
test('texture cycles rejected, one provider is shared among multiple consumers', () => {
  const g = falling();
  create(g, 'bitmap', [0, 0], 'image');
  for (const id of ['first', 'second']) {
    create(g, 'sprite', [0, 0], id);
    link(g, 'image', 'image', id, 'image');
  }
  create(g, 'stack', [0, 0], 'stack');
  link(g, 'first', 'instance', 'stack', 'a');
  link(g, 'second', 'instance', 'stack', 'b');
  link(g, 'stack', 'instance', 'render', 'instance');
  const i = compileGraph(g).image.i.instance.i;
  assert.equal(i.a.i.image, i.b.i.image);
  assert.throws(() => link(g, 'render', 'image', 'first', 'image'), /循环/);
  assert.equal(order(g).length, g.nodes.length);
});
test('simulation edits in an inactive branch do not change output', () => {
  const g = falling(),
    start = particles(g);
  const step = create(g, 'force', [0, 1], 'extra');
  setValue(step, 'y', 500);
  link(g, 'launch', 'particles', 'extra', 'particles');
  assert.deepEqual(start, particles(g));
  link(g, 'extra', 'particles', 'render', 'particles');
  assert.notDeepEqual(start, particles(g));
});
test('auto layout keeps a direct provider beside its renderer without changing image graphs', () => {
  const boxes = new Map(
    ['source', 'launch', 'instance', 'render'].map((id) => [
      id,
      { offsetLeft: 0, offsetTop: 0, offsetWidth: 184, offsetHeight: 110 },
    ]),
  );
  const edges = [
    edge('source', 'particles', 'launch', 'particles'),
    edge('launch', 'particles', 'render', 'particles'),
    edge('instance', 'instance', 'render', 'instance'),
  ];
  const x = (id, enabled) => new Map(columns(boxes, edges, enabled)).get(id)[0];
  assert.equal(x('source', false), x('instance', false));
  assert.equal(x('launch', true), x('instance', true));
  assert.ok(x('instance', true) < x('render', true));
});
test('explicit range mapping supports pixel, speed and angle values greater than 100', () => {
  const g = falling(),
    mapper = create(g, 'map', [0, 0], 'map', { x: 0.75, low: 100, high: 500 });
  mapper.operation.unit = 'speed';
  link(g, 'map', 'value', 'launch', 'speed');
  assert.ok(Math.abs(particles(g)[0].x - 400) < 1e-8);
});
