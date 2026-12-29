import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { compiler } from '../_site/compiler.mjs';
import { templates, loadTemplate } from '../_site/graph.mjs';
import { editor } from '../_site/editor.mjs';
import { tools } from '../_site/tools.mjs';

const core = await compiler(await readFile('_site/graph.wasm'));
globalThis.fetch = async (path) => new Response(await readFile('_site/' + path));
const app = editor(core, await loadTemplate('dusk'));
const api = Object.fromEntries(
  tools(
    app,
    () => ({ png: 'mock' }),
    () => ({ size: app.plugin().size }),
  ).map((t) => [t.name, t]),
);
async function call(key, args) {
  return JSON.parse(await api[key].execute(args));
}
assert.equal(Object.keys(api).length, 16);
for (const name of Object.keys(templates)) {
  assert.equal((await call('graph_template', { name })).valid, true, name);
  assert.ok((await call('plugin_export')).size > 500);
  assert.match(app.preview(), /fn graph_eval/);
  assert.deepEqual([...new Uint8Array(await app.plugin().slice(0, 4).arrayBuffer())], [80, 75, 3, 4]);
}
for (const { operation } of await call('node_list')) assert.ok(core.ports(operation));
await call('graph_template', { name: 'dusk' });
const before = app.status().revision;
assert.ok(
  (await call('node_connect', { from: { node: 'mix', port: 'color' }, to: { node: 'mix', port: 'b' } }))
    .error,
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
assert.match(app.preview(), /sin\(frame.time\)/);
await call('graph_undo');
assert.doesNotMatch(app.preview(), /sin\(frame.time\)/);
await call('parameter_publish', { key: 'falloff', enabled: true });
await call('node_set', { id: 'gradient', key: 'falloff', value: 1.75 });
assert.equal(
  (await call('graph_get')).graph.public_parameters.find((p) => p.id === 'falloff').default[0],
  1.75,
);
console.log('Web graph, Wasm, exports and tool operations OK');
