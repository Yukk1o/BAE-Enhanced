// Build the two distribution forms and reference data. Do not run the commands to derive expectations.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { schemas } from '../../web/command-schemas.mjs';
import { definitions, gradientSpec } from '../../web/command-catalog.mjs';

const [, , samples, out] = process.argv;
if (!samples || !out) throw Error('Supply the 326.1 sample directory and a new output directory');
const root = fileURLToPath(new URL('../../', import.meta.url));
const base = '8c327719724c32c3521c4397039123dc3bec92a2';
const git = (...args) => execFileSync('git', args, { cwd: root });
const source = file => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n');
const save = (file, data) => writeFileSync(join(out, file), data, { flag: 'wx' });
const json = (file, data) => save(file, JSON.stringify(data, null, 2) + '\n');
const digests = {};
function sample(file) {
  const bytes = readFileSync(join(samples, file));
  digests[file] = createHash('sha256').update(bytes).digest('hex');
  return JSON.parse(bytes);
}
mkdirSync(out);
for (const dir of ['web', 'tools', 'examples', 'discovery']) mkdirSync(join(out, dir));
const runtime = ['web/command-catalog.mjs', 'web/graph-commands.mjs', 'web/command-schemas.mjs', 'tools/graph-commands.mjs'];
for (const file of runtime) copyFileSync(join(root, file), join(out, file));
for (const file of ['README.md', 'VERIFY.md']) save(file, source(`integration/graph-commands/${file}`));
const catalog = source(runtime[0]).replace(/^export const /gm, 'const ');
const commands = source(runtime[1]).replace(/^import .*?;\n/, '');
save('main.js', catalog + '\n' + commands);
for (const [key, schema] of Object.entries(schemas)) json(key + '.json', schema);
save('enhanced.patch', git('diff', '--binary', '--full-index', base, 'HEAD', '--',
  ...runtime, 'web/tools.mjs', 'docs/aex/images.md', 'docs/aex/index.md', 'integration/graph-commands'));

const gradient = sample('gradient.workspace.json');
gradient.animationSidecar = { '5': { keys: [[0, 1], [24, 3]], expression: 'value' } };
gradient.groups[0].outputs[0]['x-note'] = '原顺序和别名';
const invert = sample('invert.hand.baegraph');
const toPort = (node, port = 'color') => ({ node, port });
const wire = (from, to) => ({ from: toPort(from), to: toPort(to) });
const inverse = { op: 'add', key: 'color_math', id: 'extra.1', position: [512, 125] };
const cut = { op: 'disconnect', ...wire('tile.4', 'tile.5') };
const link = (a, b) => ({ op: 'connect', ...wire(a, b) });
const set = { op: 'set', node: 'tile.2', key: 'falloff', value: 2 };
const saveExample = (name, value) => json(`examples/${name}.json`, value);

// Reference queries use the fixed 326.1 topology, not the runtime resolver.
function query(name, document, keys) {
  const graph = document.graph || document;
  saveExample(`${name}.inspect`, { document });
  const nodes = graph.nodes.map(node => {
    const key = keys[node.id], d = definitions.find(x => x.key === key);
    return { ...node, key, role: d.role, inputs: d.inputs, outputs: d.outputs };
  });
  const parameters = graph.public_parameters.map(p => ({
    ...p, numeric_id: gradientSpec.bindings[p.id].id,
    source: graph.nodes.find(n => n.operation.parameter === p.id).id, target: 'tile.2',
  }));
  saveExample(`${name}.inspect.expected`, { ok: true, nodes, parameters, connections: graph.connections });
}
query('gradient', gradient, {
  'tile.1': 'uv', 'tile.2': 'gradient', 'tile.3': 'color_output', 'tile.4': 'parameter:a',
  'tile.5': 'parameter:b', 'tile.6': 'parameter:start', 'tile.7': 'parameter:end', 'tile.8': 'parameter:falloff',
});
query('invert', invert, {
  'tile.1': 'image', 'tile.2': 'uv', 'tile.3': 'sample_image', 'tile.4': 'color_math', 'tile.5': 'color_output',
});
saveExample('gradient.edit', { document: gradient, ops: [set] });
const adjusted = structuredClone(gradient);
adjusted.graph.nodes.find(n => n.id === 'tile.2').input_defaults.falloff.value = 2;
adjusted.graph.public_parameters.find(p => p.id === 'falloff').default = [2, 0, 0, 0];
saveExample('gradient.edit.expected', { ok: true, document: adjusted });
saveExample('invert.edit', { document: invert, ops: [cut, inverse, link('tile.4', 'extra.1'), link('extra.1', 'tile.5')] });
const doubled = structuredClone(invert);
doubled.nodes.push({ version: 1, id: inverse.id, position: inverse.position, operation: { kind: 'color_math', operation: 'invert' } });
doubled.connections = [...invert.connections.slice(1), wire('tile.4', 'extra.1'), wire('extra.1', 'tile.5')];
saveExample('invert.edit.expected', { ok: true, document: doubled });

// A source-only image pass-through becomes a 326.1-compatible single inversion.
const pass = structuredClone(invert);
pass.nodes = pass.nodes.filter(n => n.id !== 'tile.4');
pass.connections = [...pass.connections.slice(2), wire('tile.3', 'tile.5')];
saveExample('single.edit', { document: pass, ops: [
  { op: 'disconnect', ...wire('tile.3', 'tile.5') }, inverse, link('tile.3', 'extra.1'), link('extra.1', 'tile.5'),
] });
const single = structuredClone(pass);
single.nodes.push(doubled.nodes.at(-1));
single.connections = [...pass.connections.slice(0, 2), wire('tile.3', 'extra.1'), wire('extra.1', 'tile.5')];
saveExample('single.edit.expected', { ok: true, document: single });

const errors = {};
function bad(name, document, ops, code, path) {
  saveExample(`reject-${name}.edit`, { document, ops });
  errors[`reject-${name}.edit.json`] = { code, path };
}
bad('occupied', invert, [link('tile.3', 'tile.5')], 'E_DUPLICATE', 'ops[0].to');
bad('type', invert, [cut, { op: 'connect', from: toPort('tile.2', 'value'), to: toPort('tile.5') }], 'E_TYPE', 'ops[1]');
bad('cycle', invert, [{ op: 'disconnect', ...wire('tile.3', 'tile.4') }, link('tile.4', 'tile.4')], 'E_CYCLE', 'document.connections');
bad('late', gradient, [set, { ...set, key: 'a', value: [1, 0] }], 'E_VALUE', 'ops[1].value');
bad('duplicate', gradient, [set, set], 'E_DUPLICATE', 'ops[1]');
bad('stale', invert, [{ op: 'disconnect', ...wire('tile.3', 'tile.5') }], 'E_STALE', 'ops[0]');
bad('binding', gradient, [{ op: 'disconnect', from: toPort('tile.8', 'value'), to: toPort('tile.2', 'falloff') }], 'E_BINDING', 'ops[0]');
bad('port', invert, [cut, { op: 'connect', from: toPort('tile.4', 'value'), to: toPort('tile.5') }], 'E_PORT', 'ops[1].from.port');
const unknown = structuredClone(invert);
unknown.nodes[1].operation.operation = 'unknown';
bad('unknown', unknown, [cut], 'E_UNKNOWN', 'document.nodes[1].operation');
const orphan = structuredClone(gradient);
orphan.groups[0].outputs[0].node = 'missing';
bad('group', orphan, [set], 'E_PORT', 'document.groups[0].outputs[0]');
saveExample('errors', errors);

// Fixed input requests and partial expectations for the independent group.
// These are selected by hand, without importing the command implementation.
const expected = {};
function discovery(name, request, facts) {
  json(`discovery/${name}.json`, request);
  expected[name] = facts;
}
discovery('all', {}, { first: 'uv', next_offset: 16 });
discovery('first', { creatable: true, limit: 1 }, { keys: ['uv'], next_offset: 1 });
discovery('second', { creatable: true, limit: 1, offset: 1 }, { keys: ['image'], next_offset: 2 });
discovery('gradient', { key: 'gradient', input_type: 'vec2', output_type: 'color', creatable: true },
  { keys: ['gradient'], inputs: ['coordinate'], outputs: ['color'], editable: 'falloff' });
discovery('existing', { document: gradient, key: 'gradient' },
  { keys: ['gradient'], creatable: false, reason: 'already_present' });
discovery('mapping', { document: gradient, key: 'uv_mapping', creatable: true,
  from: toPort('tile.1', 'value'), to: toPort('tile.2', 'coordinate') },
  { keys: ['uv_mapping'], inputs: ['coordinate', 'translation', 'scale', 'pivot'], outputs: ['value'],
    occupied_by: toPort('tile.1', 'value'), compiler: 'unavailable' });
const mappingOps = [
  { op: 'disconnect', from: toPort('tile.1', 'value'), to: toPort('tile.2', 'coordinate') },
  { op: 'add', key: 'uv_mapping', id: 'map.1', position: [1, 60] },
  { op: 'set', node: 'map.1', key: 'rotation', value: 15 },
  { op: 'connect', from: toPort('tile.1', 'value'), to: toPort('map.1', 'coordinate') },
  { op: 'connect', from: toPort('map.1', 'value'), to: toPort('tile.2', 'coordinate') },
];
saveExample('mapping.edit', { document: gradient, ops: mappingOps });
const mapped = structuredClone(gradient);
mapped.graph.nodes.push({
  id: 'map.1', version: 1, position: [1, 60], operation: { kind: 'uv_mapping' },
  input_defaults: {
    translation: { type: 'vec2', value: [0, 0] }, rotation: { type: 'float', value: 15 },
    scale: { type: 'vec2', value: [1, 1] }, pivot: { type: 'vec2', value: [0.5, 0.5] },
  },
});
mapped.graph.connections = [
  ...gradient.graph.connections.filter(w => w.to.port !== 'coordinate'),
  { from: toPort('tile.1', 'value'), to: toPort('map.1', 'coordinate') },
  { from: toPort('map.1', 'value'), to: toPort('tile.2', 'coordinate') },
];
saveExample('mapping.edit.expected', { ok: true, document: mapped });
discovery('invert', { document: pass, key: 'color_math', creatable: true,
  from: toPort('tile.3'), to: toPort('tile.5') },
  { keys: ['color_math'], inputs: ['color'], outputs: ['color'], occupied_by: toPort('tile.3'), compiler: 'conditional' });
discovery('split', { key: 'split_color', output_type: 'float' },
  { keys: ['split_color'], outputs: ['r', 'g', 'b', 'a'] });
discovery('two-inputs', { key: 'layer_over', input_type: 'color' },
  { keys: ['layer_over'], inputs: ['foreground', 'background'], compiler: 'unavailable' });
discovery('old', { key: 'uv_mapping', format_version: 1 },
  { keys: ['uv_mapping'], readable: true, creatable: false, reason: 'template_version' });
discovery('too-new', { key: 'layer_over', format_version: 14 },
  { keys: ['layer_over'], readable: false, creatable: false, reason: 'version' });
discovery('output', { key: 'color_output' }, { keys: ['color_output'], reason: 'read_only', creatable: false });
discovery('binding', { key: 'parameter:a' }, { keys: ['parameter:a'], inputs: [], outputs: [], numeric_id: 1 });
discovery('empty-binding', { key: 'parameter:a', output_type: 'color' }, { keys: [] });
discovery('empty-key', { key: 'unknown.1' }, { keys: [] });
discovery('empty-type', { input_type: 'image', output_type: 'float' }, { keys: [] });
discovery('reject-binding', { document: gradient, from: toPort('tile.4', 'value') }, { code: 'E_BINDING', path: 'from.port' });
discovery('reject-field', { document: gradient, to: toPort('tile.2', 'falloff') }, { code: 'E_BINDING', path: 'to.port' });
discovery('reject-direction', { document: invert, from: toPort('tile.5') }, { code: 'E_PORT', path: 'from.port' });
discovery('reject-id', { document: invert, from: toPort('tile', 'value') }, { code: 'E_NODE', path: 'from.node' });
discovery('reject-conflict', { document: invert, from: toPort('tile.4'), input_type: 'float' }, { code: 'E_TYPE', path: 'input_type' });
discovery('reject-source', { from: toPort('tile.1') }, { code: 'E_REQUIRED', path: 'document' });
discovery('reject-version', { document: invert, format_version: 2 }, { code: 'E_VERSION', path: 'format_version' });
discovery('reject-type', { output_type: 'Color' }, { code: 'E_TYPE', path: 'output_type' });
discovery('reject-extra', { name: '颜色' }, { code: 'E_UNKNOWN', path: '$.name' });
discovery('reject-limit', { limit: 0 }, { code: 'E_SCHEMA', path: 'limit' });
json('discovery/expected-facts.json', expected);
json('sources.json', {
  version: '336.1', base, commit: git('rev-parse', 'HEAD').toString().trim(),
  branch: git('branch', '--show-current').toString().trim(),
  upstream: 'FELIXDAD/BetterEffects@10e92330e6c6365972e9906b158fe8d5909d07f4',
  catalog283: '2424a306f1dd128b893535e86ae06c61cdae30747e0793414ce03f4e5584a608',
  sources326: digests, fixtures: 'Reference expectations only. No execution or host validation.',
  create: definitions.filter(n => n.role === 'palette').map(d => d.key),
});
