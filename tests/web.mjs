import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { compiler } from '../_site/compiler.mjs';
import { templates, loadExample as loadTemplate } from '../_site/runtime-enhanced-examples.mjs';
import { editor } from '../_site/editor.mjs';
import { prepareFrames } from '../_site/preview.mjs';
import { insertionPoint } from '../_site/board.mjs';
import { tools } from '../_site/tools.mjs';
import { cameraTests } from './web-camera.mjs';
import { selectionTests } from './web-selection.mjs';
import { proceduralTests } from './web-procedural.mjs';

const core = await compiler(await readFile('_site/graph.wasm'));
assert.deepEqual(insertionPoint([0, 0], []), [-90, -30]);
const boxes = [
  { left: 0, width: 180, bottom: 309 },
  { left: 320, width: 180, bottom: 199 },
  { left: 600, width: 180, bottom: 247 },
];
assert.deepEqual(insertionPoint([390, 135], boxes), [320, 233]);
for (let i = 0; i < 10; i++) {
  const [left, top] = insertionPoint([390, 135], boxes);
  for (const b of boxes) assert.ok(Math.abs(left - b.left) >= 196 || top >= b.bottom + 34);
  boxes.push({ left, width: 180, bottom: top + 75 + i * 18 });
}
globalThis.fetch = async (path) => new Response(await readFile('_site/' + path));
const app = editor(core, await loadTemplate('dusk'));
const registered = tools(
  app,
  (seconds, output, divisor) => ({ png: 'mock', seconds, output, divisor }),
  () => ({ size: app.plugin().size }),
);
assert.deepEqual(registered.map(tool => tool.name).sort(), [
  'camera_set',
  'graph_discover',
  'graph_edit',
  'graph_get',
  'graph_inspect',
  'graph_preview',
  'graph_replace',
  'graph_template',
  'graph_undo',
  'graph_validate',
  'node_connect',
  'node_create',
  'node_disconnect',
  'node_list',
  'node_move',
  'node_remove',
  'node_set',
  'parameter_publish',
  'plugin_export',
  'profile_set',
  'selection_apply',
  'selection_get',
  'selection_preview',
  'wgsl_set',
], 'WebMCP tool registration');
const api = Object.fromEntries(registered.map(tool => [tool.name, tool]));
async function call(key, args) {
  return JSON.parse(await api[key].execute(args));
}
for (const name of Object.keys(templates)) {
  assert.equal((await call('graph_template', { name })).valid, true, name);
  if (name === 'camera-pulse') {
    assert.equal(app.current.camera.mode, 'pulse');
    assert.equal(app.status().nativeOnly, true);
    assert.equal(app.status().controlCount, 3);
    assert.equal(app.preview().timed, true);
    assert.match((await call('plugin_export')).error, /摄影机/);
    continue;
  }
  if (name === 'camera-grid') {
    const result = await call('graph_validate');
    assert.ok(result.nativeOnly);
    assert.equal(result.controlCount, 5);
    assert.match(app.preview().shader, /camera_forward/);
    assert.equal(app.preview().timed, false);
    continue;
  }
  if (name === 'camera-target') {
    const result = await call('graph_validate');
    assert.ok(result.nativeOnly);
    assert.equal(result.controlCount, 3);
    assert.match((await call('plugin_export')).error, /摄影机/);
    assert.match(app.preview().shader, /camera_view_projection/);
    const { graph } = await call('graph_get');
    assert.equal(graph.format_version, 6);
    const { inputs, outputs } = graph.nodes.find((n) => n.id === 'target').operation;
    assert.ok((await call('wgsl_set', { id: 'target', inputs, outputs })).valid);
    assert.equal(app.current.graph.format_version, 6);
    assert.equal(app.preview(['camera', 'view']).values.length, 233);
    continue;
  }
  assert.equal(app.status().nativeOnly, false);
  assert.match(app.status().matchName, /^[a-z0-9.-]+\/[a-z][a-z0-9_-]*$/);
  assert.ok(app.status().matchName.length <= 31, name);
  assert.ok(
    app.status().wgslControls.every((p) => p.id >= 1 && p.id <= 9999999),
    name,
  );
  assert.ok((await call('plugin_export')).size > 500);
  assert.match(app.preview().shader, /fn evaluate/);
  assert.deepEqual(
    [...new Uint8Array(await app.plugin().slice(0, 4).arrayBuffer())],
    [80, 75, 3, 4],
  );
}
for (const { operation } of await call('node_list')) assert.ok(core.ports(operation));
await call('graph_template', { name: 'dusk' });
const before = app.status().revision;
assert.ok(
  (
    await call('node_connect', {
      from: { node: 'mix', port: 'color' },
      to: { node: 'mix', port: 'b' },
    })
  ).error,
);
assert.equal(app.status().revision, before);
assert.equal(
  (
    await call('node_create', {
      id: 'custom',
      operation: { kind: 'wgsl', input: true, expression: 'color' },
      position: [500, 370],
    })
  ).valid,
  false,
);
assert.ok((await call('plugin_export')).error);
assert.deepEqual(
  (await call('graph_get')).graph.nodes.find((n) => n.id === 'custom').position,
  [500, 370],
);
assert.match(app.preview().shader, /fn drawn_fs/);
assert.throws(() => app.preview(['custom', 'color']), /missing inputs/);
const gpu = { prepare: async (frame) => frame };
const unwired = await prepareFrames(app, gpu, ['custom', 'color'], undefined, true);
assert.equal(unwired.branch.status, 'rejected');
assert.deepEqual(unwired.final, app.preview());
const direct = await prepareFrames(app, gpu, [], undefined, true);
assert.equal(direct.branch.value, direct.final);
await call('node_connect', {
  from: { node: 'mix', port: 'color' },
  to: { node: 'custom', port: 'color' },
});
assert.equal(
  (
    await call('node_connect', {
      from: { node: 'custom', port: 'color' },
      to: { node: 'output', port: 'color' },
    })
  ).valid,
  true,
);
assert.ok((await call('node_set', { id: 'custom', key: 'expression', value: 'loop {}' })).error);
assert.equal(
  (
    await call('node_set', {
      id: 'custom',
      key: 'expression',
      value: 'vec4f(color.rgb * sin(time), color.a)',
    })
  ).valid,
  true,
);
assert.match(app.preview().shader, /sin\(u.time\)/);
await call('graph_undo');
assert.doesNotMatch(app.preview().shader, /sin\(u.time\)/);
await call('parameter_publish', { key: 'falloff', enabled: true });
await call('node_set', { id: 'gradient', key: 'falloff', value: 1.75 });
assert.equal(
  (await call('graph_get')).graph.public_parameters.find((p) => p.id === 'falloff').default[0],
  1.75,
);
const pulse = await call('graph_template', { name: 'pulse-ports' });
assert.equal(pulse.controlCount, 4);
assert.equal(pulse.matchName, 'io.yukk1o.pulse/graph');
assert.deepEqual(
  pulse.wgslControls.map((p) => p.id),
  [101, 102, 103, 104],
);
const originalProfile = (await call('graph_get')).options;
assert.equal(originalProfile.wgsl_ids.length, 4);
const invalidProfile = await call('profile_set', {
  options: { id: 'org.example.far.too.long.for.aep' },
});
assert.match(invalidProfile.error, /31 ASCII/);
assert.equal(invalidProfile.revision, pulse.revision);
assert.deepEqual((await call('graph_get')).options, originalProfile);
assert.doesNotMatch(app.preview().shader, /params\.p/);
const request = { seconds: 1, output: { node: 'pulse', port: 'amount' }, divisor: 4 };
assert.deepEqual(await call('graph_preview', request), { ...request, png: 'mock' });
const mask = app.preview(['pulse', 'amount']);
const brokenSink = await prepareFrames(
  app,
  {
    async prepare(frame) {
      if (frame.shader !== mask.shader) throw Error('sink pipeline failed');
      return frame;
    },
  },
  ['pulse', 'amount'],
  undefined,
  true,
);
assert.deepEqual(brokenSink.branch.value, mask);
assert.equal(brokenSink.final, undefined);
assert.match(mask.shader, /graph_output\(vec4f\(vec3f\(/);
const transient = app.preview(['pulse', 'amount'], { id: 'pulse', key: 'rate', value: 3.75 });
assert.equal(mask.shader, transient.shader);
assert.equal(transient.values[6][0], 3.75);
assert.notEqual(mask.values[6][0], transient.values[6][0]);
assert.equal(app.status().revision, pulse.revision);
assert.deepEqual(app.preview(['pulse', 'amount']), mask);
assert.throws(() => app.preview(['pulse', 'missing']), /unknown output/);
const spec = (await call('graph_get')).graph.nodes[0].operation;
const { inputs, outputs } = spec;
const patch = { id: 'pulse', inputs, outputs };
const failed = await call('wgsl_set', { ...patch, outputs: outputs.slice(0, 1) });
assert.ok(failed.error);
assert.equal(failed.revision, pulse.revision);
const updated = await call('wgsl_set', {
  ...patch,
  inputs: [...inputs, { key: 'gain', type: 'float', default: 0.6 }],
  outputs: [{ ...outputs[0], expression: 'tint * gain' }, outputs[1]],
});
assert.equal(updated.controlCount, 5);
assert.equal(updated.wgslControls[4].port, 'gain');
assert.equal((await call('node_set', { id: 'pulse', key: 'gain', value: 0.75 })).valid, true);
assert.equal(app.preview(['pulse', 'light']).values[10][0], 0.75);
await call('node_create', { id: 'clock', operation: { kind: 'time' }, position: [0, 0] });
const to = { node: 'pulse', port: 'gain' };
const wired = await call('node_connect', { from: { node: 'clock', port: 'value' }, to });
assert.equal(wired.controlCount, 4);
assert.deepEqual(wired.wgslControls, pulse.wgslControls);
await call('node_disconnect', { to });
await call('node_remove', { id: 'clock' });
const restored = (await call('graph_validate')).wgslControls;
assert.deepEqual(restored.slice(0, 4), pulse.wgslControls);
assert.deepEqual(restored[4], { ...updated.wgslControls[4], default: 0.75 });
assert.equal(app.preview(['pulse', 'light']).values[10][0], 0.75);
await call('wgsl_set', patch);
assert.equal(app.status().controlCount, 4);
assert.equal((await call('graph_undo')).controlCount, 5);
assert.equal(updated.wgslControls[4].id, 105);
await call('wgsl_set', patch);
const withRetired = (await call('graph_get')).options.wgsl_ids;
assert.equal(withRetired.find((p) => p.port === 'gain').id, 105);
const changed = await call('profile_set', { options: { id: 'org.demo.glow', version: '1.1.0' } });
assert.equal(changed.matchName, 'org.demo.glow/graph');
assert.equal(
  (await call('profile_set', { options: { version: '1.2.0' } })).matchName,
  changed.matchName,
);
const saved = await call('graph_get');
assert.deepEqual(saved.options.wgsl_ids, withRetired);
app.load(JSON.parse(JSON.stringify({ graph: saved.graph, options: saved.options })));
const inserted = await call('wgsl_set', {
  ...patch,
  inputs: [{ key: 'alpha', type: 'float', default: 0.5 }, ...inputs],
});
assert.equal(inserted.wgslControls[0].id, 106);
assert.deepEqual(inserted.wgslControls.slice(1), pulse.wgslControls);
assert.equal((await call('graph_undo')).controlCount, 4);
assert.deepEqual((await call('graph_get')).options.wgsl_ids, withRetired);
const prism = await call('graph_template', { name: 'prism-dial' });
assert.equal(prism.matchName, 'io.yukk1o.prism/graph');
assert.deepEqual(
  prism.wgslControls.map((p) => p.id),
  [101, 102, 103, 104],
);
assert.deepEqual(
  prism.wgslControls.map((p) => p.control),
  ['angle', 'checkbox', 'popup', 'slider'],
);
const badMenu = await call('node_set', { id: 'pulse', key: 'bands', value: 0 });
assert.match(badMenu.error, /1-based/);
assert.equal(badMenu.revision, prism.revision);
assert.equal((await call('node_set', { id: 'pulse', key: 'flip', value: 1 })).valid, true);
assert.doesNotMatch(app.preview().shader, /params\.p/);
console.log('Web graph, Wasm, exports and tool operations OK');
await cameraTests(app, call);
await selectionTests(core);
await proceduralTests(core);
