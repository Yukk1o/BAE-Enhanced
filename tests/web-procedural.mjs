import assert from 'node:assert/strict';
import { editor } from '../_site/editor.mjs';
import { catalog, node, title } from '../_site/graph.mjs';
import { loadExample as loadTemplate } from '../_site/runtime-enhanced-examples.mjs';
import { procedural, fields } from '../_site/procedural.mjs';
import { instances } from '../_site/field-preview.mjs';

export async function proceduralTests(core) {
  const example = await loadTemplate('procedural-field');
  const app = editor(core, example);
  const original = structuredClone(app.current);
  assert.equal(app.status().controlCount, 11);
  assert.equal(app.status().matchName, 'local.fx.wave.field/graph');
  assert.deepEqual(app.current.options.wgsl_ids, example.options.wgsl_ids);
  assert.equal(app.preview(['grid', 'cell']).timed, false);
  assert.equal(app.preview(['random', 'value']).timed, false);
  assert.equal(app.preview(['wave', 'level']).timed, true);
  assert.equal(app.preview().timed, true);
  assert.equal(procedural.length, 5);
  for (const { id, name, operation } of procedural) {
    assert.equal(title(operation), name);
    assert(catalog.includes(operation));
    assert.deepEqual(node(example.graph, id).operation, operation);
    const added = app.apply('node_create', {
      operation: structuredClone(operation),
      position: [0, 500],
    });
    assert.equal(added.id, id + '_1');
    assert.equal(node(app.current.graph, added.id).display_name, name);
    assert.equal(added.valid, false);
    app.undo();
    assert.deepEqual(app.current, original);
  }
  const connect = (from, port, to, input) => app.apply('node_connect', {
    from: { node: from, port }, to: { node: to, port: input },
  });
  assert.throws(() => connect('grid', 'cell', 'wave', 'distance'), /类型不匹配/);
  assert.deepEqual(app.current, original);
  app.apply('node_set', { id: 'random', key: 'seed', value: 72 });
  assert.equal(node(example.graph, 'random').operation.inputs[1].default, 7);
  const saved = JSON.parse(JSON.stringify(app.current));
  app.load(saved);
  assert.equal(app.status().controlCount, 11);
  assert.deepEqual(app.current.options, original.options);
  assert.equal(node(app.current.graph, 'random').operation.inputs[1].default, 72);

  // A legacy import with unknown addresses stays blocked. An actual edit on
  // a validated legacy project may append controls without renumbering it.
  for (const id of ['local.baegraph.field', 'local.baegraph-x.g12']) {
    const legacy = structuredClone(original);
    legacy.options.id = id;
    legacy.options.wgsl_ids[0].id = 701;
    const invalid = structuredClone(legacy);
    invalid.options.wgsl_ids.shift();
    assert.throws(() => app.load(invalid), /Legacy WGSL/);
    app.load(legacy);
    const old = app.current.options.wgsl_ids;
    const to = { node: 'ring', port: 'width' };
    assert.equal(connect('random', 'value', to.node, to.port).controlCount, 10);
    const wired = JSON.parse(JSON.stringify(app.current));
    app.load(wired);
    assert.equal(app.apply('node_disconnect', { to }).controlCount, 11);
    assert.deepEqual(app.current.options.wgsl_ids, old);
    app.undo();
    assert.deepEqual(app.current, wired);
    app.redo();
    assert.deepEqual(app.current, legacy);
    const operation = node(legacy.graph, 'wave').operation;
    app.apply('node_create', { operation, position: [300, 590] });
    connect('grid', 'distance', 'wave_1', 'distance');
    const result = connect('wave_1', 'level', 'palette', 'level');
    assert.equal(result.matchName, id + '/graph');
    assert.equal(result.controlCount, 14);
    const ids = app.current.options.wgsl_ids;
    assert.equal(new Set(ids.map((p) => p.id)).size, 14);
    assert.deepEqual(ids.filter((p) => p.node !== 'wave_1'), old);
    const reopened = editor(core, JSON.parse(JSON.stringify(app.current)));
    assert.deepEqual(reopened.current.options.wgsl_ids, ids);
    assert.equal(reopened.status().matchName, result.matchName);
    assert((await reopened.plugin().arrayBuffer()).byteLength > 500);
  }
  console.log('Procedural presets, typed connections, time, undo, legacy IDs and reopening OK');
  const local = await loadTemplate('local-fields');
  app.load(local);
  assert.equal(app.status().controlCount, 11);
  assert.equal(app.status().matchName, 'local.fx.local.fields/graph');
  assert.equal(fields.length, 5);
  for (const { id, operation, name } of fields) {
    assert(catalog.includes(operation));
    assert.equal(title(operation), name);
    assert.deepEqual(node(local.graph, id).operation, operation);
    const added = app.apply('node_create', { operation, position: [0, 520] });
    assert.equal(added.id, id + '_1');
    app.undo();
    assert.deepEqual(app.current, local);
  }
  assert.throws(() => connect('coords', 'value', 'field_mix', 'b'), /类型不匹配/);
  const to = { node: 'remap', port: 'field' };
  assert.equal(app.apply('node_disconnect', { to }).valid, false);
  app.undo();
  assert.deepEqual(app.current, local);
  for (const port of ['union', 'subtract', 'minimum', 'add', 'multiply']) {
    assert.equal(connect('field_mix', port, 'remap', 'field').valid, true);
    assert.equal(app.preview(['field_mix', port]).timed, false);
    assert.deepEqual(app.current.options, local.options);
  }
  connect('local_tint', 'matte', 'output', 'color');
  app.apply('node_set', { id: 'radial', key: 'focus', value: [0.22, 0.73] });
  const restored = editor(core, JSON.parse(JSON.stringify(app.current)));
  assert.deepEqual(restored.current, app.current);
  assert.equal(restored.status().valid, true);
  assert((await restored.plugin().arrayBuffer()).byteLength > 500);
  for (const divisor of [1, 2, 4]) {
    const w = 960 / divisor, h = 540 / divisor;
    const rgba = new Uint8Array(w * h * 4);
    rgba[4 * (Math.floor(54.5 / divisor) * w + Math.floor(48.5 / divisor))] = 255;
    const items = instances(rgba, w, h);
    assert.equal(items.length, 50);
    assert.equal(items[0].scale, 1.46);
    assert.equal(items[0].angle, 32);
    assert(Math.abs(items[0].opacity - 0.3) < 1e-6);
    assert.equal(items[0].color[0], 1);
    assert(items.slice(1).every((item) => item.weight === 0 && item.scale === 1));
  }
  console.log('Local fields, five mix modes, typed wiring, undo, controls and reload OK');
}
