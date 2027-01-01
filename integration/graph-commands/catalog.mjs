// Project the reviewed 283.1 catalogue into a small dependency for the browser and script.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const bytes = readFileSync(process.argv[2]);
const sha = createHash('sha256').update(bytes).digest('hex');
if (sha !== '2424a306f1dd128b893535e86ae06c61cdae30747e0793414ce03f4e5584a608')
  throw Error('Expected the 283.1 catalog.json. Review any schema changes before updating.');
const { nodes, document } = JSON.parse(bytes);
const kinds = new Set([
  'uv', 'position', 'resolution', 'time', 'frame_index', 'image', 'sample_image',
  'uv_mapping', 'gradient', 'parameter', 'color_output', 'color_math', 'layer_over',
  'float', 'vec2', 'vec3', 'color', 'splat', 'math', 'split_color', 'combine_color',
  'split_vec2', 'combine_vec2', 'split_vec3', 'combine_vec3',
]);
const ports = list => list.map(({ key, type, required, default: d }) => ({ key, type, required, default: d }));
const label = ({ name, english_name }) => ({ name, english_name });
const portLabels = list => Object.fromEntries(list.map(p => [p.key, label(p)]));
const rows = Object.values(nodes).filter(n => kinds.has(n.kind) && !n.dynamic).map(n => ({
  key: n.key, role: n.role, min: n.minimum_version, addMin: n.template_minimum,
  template: n.template, inputs: ports(n.inputs), outputs: ports(n.outputs),
  // Keep presentation metadata outside the 330.1 inspect port records.
  labels: { ...label(n), inputs: portLabels(n.inputs), outputs: portLabels(n.outputs) },
}));
writeFileSync(new URL('../../web/command-catalog.mjs', import.meta.url),
  `// 283.1 ${sha} | integration/graph-commands/catalog.mjs\n` +
  `export const gradientSpec = ${JSON.stringify(document.gradient)};\n` +
  `export const definitions = [\n${rows.map(n => `  ${JSON.stringify(n)},`).join('\n')}\n];\n` +
  `export const portTypes = [...new Set(definitions.flatMap(d => [...d.inputs, ...d.outputs].map(p => p.type)))];\n`);
