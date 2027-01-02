import assert from 'node:assert/strict';
import { editor } from '../_site/editor.mjs';
import { selection } from '../_site/selection.mjs';
import { tools } from '../_site/tools.mjs';
import { node, fragment } from '../_site/graph.mjs';
import { loadExample as loadTemplate } from '../_site/runtime-enhanced-examples.mjs';
import { literalSelection, extractControl } from '../_site/wgsl-edit.mjs';
import { columns } from '../_site/canvas.mjs';

export async function selectionTests(core) {
  const app = editor(core, await loadTemplate('tidal-light'));
  let busy = false,
    reviewed,
    pause;
  async function preview(seconds = 0.4, port, divisor, next = app) {
    if (pause) await pause;
    const target = port ? [port.node, port.port] : [];
    const frame = next.preview(target);
    return { seconds, hash: JSON.stringify([frame.shader, frame.values]), divisor };
  }
  const scope = selection(
    app,
    preview,
    (r) => (reviewed = r),
    () => busy,
  );
  const api = Object.fromEntries(
    tools(app, preview, () => {}, scope).map((tool) => [tool.name, tool]),
  );
  async function call(name, args, ctx) {
    return JSON.parse(await api[name].execute(args, ctx));
  }
  const apply = (previewId) => call('selection_apply', { previewId });
  const stage = (edits, extra = {}, ctx) =>
    call('selection_preview', { selectionId: scope.read().selectionId, edits, ...extra }, ctx);
  assert.deepEqual((await call('selection_get')).nodes, []);
  const warp = { op: 'set', node: 'flow', key: 'warp', value: 0.108 };
  assert.match((await stage([warp])).error, /选择/);
  scope.select(['flow', 'palette']);
  const initial = app.current,
    before = app.status();
  const get = await call('selection_get');
  assert.deepEqual(get.ids, ['flow', 'palette']);
  assert.deepEqual(
    get.nodes.map((n) => n.id),
    get.ids,
  );
  assert(!get.connections.some((c) => c.to.node === 'output'));
  assert(get.controls.every((c) => get.ids.includes(c.node)));
  assert(get.ports[0].inputs.some(([k, t]) => k === 'angle' && t === 'float'));
  get.nodes[0].operation.inputs[3].default = 0;
  assert.equal(node(initial.graph, 'flow').operation.inputs[3].default, 0.066);
  const extract = {
    op: 'extract',
    node: 'flow',
    key: 'density',
    name: '密度',
    english_name: 'Density',
    output: 'strands',
    literal: '430.0',
    range: [10, 900],
  };
  const eq = {
    op: 'expression',
    node: 'flow',
    output: 'light',
    expression: '0.7 + 0.21 * sin(angle + phase)',
  };
  const tint = { op: 'set', node: 'palette', key: 'ice', value: [0.05, 0.96, 0.7, 1] };
  const changes = [warp, tint, eq, extract];
  for (const edits of [
    [warp, { ...warp, node: 'orbit', key: 'radius' }],
    [{ ...warp, op: 'remove' }],
    [warp, { ...eq, expression: 'oops' }],
    [warp, { ...eq, output: 'missing' }],
    [warp, { ...warp, value: 1.5 }],
    [{ ...warp, key: 'angle' }],
    [{ ...warp, value: [] }],
    [{ ...extract, key: 'warp' }],
    [{ ...extract, key: 'uv' }],
    [{ ...extract, range: [1, 2] }],
    [{ ...extract, literal: '4' }],
    [{ ...tint, value: [0, 1] }],
    [],
    Array(65).fill(warp),
  ]) {
    assert((await stage(edits)).error, JSON.stringify(edits));
    assert.equal(app.current, initial);
    assert.deepEqual(app.status(), before);
    assert(!app.undoable);
  }
  assert((await stage([warp], { output: { node: 'orbit', port: 'angle' } })).error);
  const p = await stage(changes, { output: { node: 'flow', port: 'bands' } });
  assert(!p.error, p.error);
  assert(p.controls.some((c) => c.port === 'density' && c.default === 430));
  assert.equal(p.before.seconds, p.after.seconds);
  assert.notEqual(p.before.hash, p.after.hash);
  assert.equal(app.current, initial);
  assert.deepEqual(reviewed.edits, changes);
  assert.equal((await apply(p.previewId)).revision, before.revision + 1);
  assert.equal(reviewed, undefined);
  assert((await apply(p.previewId)).error);
  assert.deepEqual(app.current.graph.connections, initial.graph.connections);
  for (const n of ['light', 'orbit', 'output'])
    assert.deepEqual(node(app.current.graph, n), node(initial.graph, n));
  const flow = node(app.current.graph, 'flow').operation;
  assert.equal(
    flow.outputs[0].expression,
    node(initial.graph, 'flow').operation.outputs[0].expression,
  );
  assert.match(flow.outputs[1].expression, /^density /);
  const after = app.current;
  assert.equal(app.status().matchName, before.matchName);
  for (const c of before.wgslControls) {
    const n = app.status().wgslControls.find((n) => n.node === c.node && n.port === c.port);
    assert.equal(c.id, n.id);
    assert.equal(c.native_id, n.native_id);
  }
  assert(app.plugin().size > 1000);
  app.undo();
  assert.equal(app.current.graph, initial.graph);
  assert.deepEqual(app.status().wgslControls, before.wgslControls);
  app.redo();
  assert.deepEqual(app.current, after);
  app.undo();
  assert((await stage([warp], { selectionId: get.selectionId })).error);
  const staged = await stage([warp]);
  scope.select(['palette']);
  scope.select(['flow', 'palette']);
  assert((await apply(staged.previewId)).error);
  const a = await stage([warp]),
    b = await stage([tint]);
  assert((await apply(a.previewId)).error);
  scope.discard();
  assert((await apply(b.previewId)).error);
  const pending = await stage([tint]);
  app.apply('node_move', { id: 'orbit', position: [1, 2] });
  assert((await apply(pending.previewId)).error);
  busy = true;
  assert((await stage([warp])).error);
  busy = false;
  let resolve;
  pause = new Promise((r) => (resolve = r));
  const race = stage([warp]);
  scope.select(['palette']);
  resolve();
  assert((await race).error);
  assert.equal(reviewed, undefined);
  const cancel = new AbortController();
  const interrupted = stage([tint], {}, { signal: cancel.signal });
  cancel.abort();
  assert((await interrupted).error);
  assert.equal(reviewed, undefined);
  pause = undefined;
  const boxes = new Map(
    initial.graph.nodes.map((n) => [
      n.id,
      { offsetWidth: 184, offsetHeight: 100, offsetTop: n.position[1] },
    ]),
  );
  const coords = new Map(columns(boxes, initial.graph.connections));
  for (const c of initial.graph.connections)
    assert(coords.get(c.from.node)[0] < coords.get(c.to.node)[0]);
  app.apply('move_selection', { positions: [...coords] });
  assert.deepEqual(node(app.current.graph, 'orbit').position, coords.get('orbit'));
  app.undo();
  app.apply('fold_node', { id: 'flow' });
  assert(node(app.current.graph, 'flow').collapsed);
  app.apply('delete_selection', { ids: ['orbit', 'flow'] });
  assert.equal(app.current.graph.nodes.length, 3);
  app.undo();
  assert.equal(app.current.graph.nodes.length, 5);
  const original = app.current;
  assert.throws(() => fragment(original.graph, ['output']), /颜色输出/);
  const part = fragment(original.graph, ['orbit', 'flow']);
  part.nodes[0].operation.inputs[0].id = 123;
  const { pasted } = app.apply('paste', { part, dy: 500 });
  assert.equal(pasted.length, 2);
  assert.equal(part.nodes[0].operation.inputs[0].id, 123);
  assert.equal(node(app.current.graph, pasted[0]).operation.inputs[0].id, undefined);
  assert(node(app.current.graph, pasted[1]).collapsed);
  assert(!pasted.some((k) => original.graph.nodes.some((n) => n.id === k)));
  const copied = app.current.graph.connections.slice(original.graph.connections.length);
  assert.equal(copied.length, 3);
  assert(copied.every((c) => c.from.node === pasted[0] && c.to.node === pasted[1]));
  app.undo();
  assert.deepEqual(app.current.graph, original.graph);
  const dusk = await loadTemplate('dusk');
  app.load(dusk);
  const first = node(dusk.graph, 'gradient').input_defaults;
  app.apply('swap_colors', { id: 'gradient' });
  const next = node(app.current.graph, 'gradient').input_defaults;
  assert.deepEqual(next.a, first.b);
  assert.deepEqual(next.b, first.a);
  for (const key of ['a', 'b']) {
    assert.deepEqual(
      app.current.graph.public_parameters.find((p) => p.id === key).default,
      next[key].value,
    );
  }
  app.undo();
  assert.deepEqual(app.current.graph, dusk.graph);
  await testControls(app, scope, stage, apply);
  console.log(
    'Canvas scope, stale/cancelled previews, atomic edits, WGSL promotion and ID stability OK',
  );
}

async function testControls(app, scope, stage, apply) {
  const demo = await loadTemplate('aurora');
  app.load(demo);
  scope.select(['aurora']);
  const signal = app.status().matchName;
  const seed = {
    op: 'extract',
    node: 'aurora',
    key: 'waves',
    output: 'color',
    literal: '14.0',
    range: [1, 50],
  };
  const p = await stage([seed]);
  assert(!p.error, p.error);
  assert((await apply(p.previewId)).valid);
  assert.equal(app.current.graph.format_version, 5);
  assert.equal(app.status().matchName, signal);
  assert.deepEqual(app.current.graph.connections, demo.graph.connections);
  const op = node(app.current.graph, 'aurora').operation;
  assert.equal(op.inputs[0].key, 'color');
  assert.equal(op.inputs[1].default, 14);
  assert.equal(op.outputs[0].key, 'color');
  assert.match(op.outputs[0].expression, /waves \* uv/);
  const original = node(demo.graph, 'aurora').operation;
  const actual = extractControl(original, seed);
  assert.deepEqual(actual, op);
  assert.throws(() =>
    extractControl(op, { ...seed, key: 'other', literal: '0.5', range: undefined }),
  );
  const vector = await stage([
    { ...seed, literal: 'vec3f(0.12, 0.95, 0.83)', key: 'point', range: undefined },
  ]);
  assert(!vector.error, vector.error);
  assert((await apply(vector.previewId)).valid);
  assert(app.status().wgslControls.some((c) => c.type === 'vec3' && c.port === 'point'));
  const v = 'vec4f(0.1, 0.2, 0.3, 1.0)';
  assert.equal(literalSelection(v, 0, v.length).type, 'color');
  for (const [literal, type] of [
    ['-0.5', 'float'],
    ['.025f', 'float'],
    ['1.0e-3', 'float'],
    ['vec2f(2.0)', 'vec2'],
    ['vec3f(0.2, 1.0, 2)', 'vec3'],
    [v, 'color'],
  ]) {
    assert.equal(literalSelection(literal, 0, literal.length).type, type);
  }
  for (const [text, start, end] of [
    ['v2', 1, 2],
    ['1e-3', 3, 4],
    ['x-3', 1, 3],
    ['m[1]', 2, 3],
    ['0.25', 2, 4],
    ['vec4f(2.0)', 0, 10],
    ['0.0f', 0, 3],
    ['', 0, 0],
  ]) {
    assert.throws(() => literalSelection(text, start, end));
  }
  const code = '0.5 + 0.5 * cos(time)';
  const choice = literalSelection(code, 6, 9);
  assert.equal(choice.occurrence, 2);
  const named = extractControl(
    { kind: 'wgsl', inputs: [], outputs: [{ key: 'value', type: 'float', expression: code }] },
    { ...choice, key: 'amount', output: 'value' },
  );
  assert.equal(named.outputs[0].expression, '0.5 + amount * cos(time)');
  app.load(await loadTemplate('camera-grid'));
  const originalCamera = structuredClone(app.current.camera);
  const target = app.current.graph.nodes.find((n) =>
    n.operation.inputs?.some((p) => p.key === 'floorY'),
  );
  assert(target);
  scope.select([target.id]);
  const edit = await stage([{ op: 'set', node: target.id, key: 'floorY', value: 610 }]);
  assert(!edit.error, edit.error);
  assert((await apply(edit.previewId)).nativeOnly);
  assert.deepEqual(app.current.camera, originalCamera);
  assert.throws(() => app.plugin(), /摄影机/);
}
