import { execFileSync } from 'node:child_process';
import { cpSync, copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const target = 'wasm32-unknown-unknown';
execFileSync(
  'cargo',
  ['build', '--locked', '--release', '--target', target, '--example', 'graph_web'],
  { stdio: 'inherit' },
);
const output = '_site';
mkdirSync(output, { recursive: true });
cpSync('web', output, { recursive: true });
cpSync('assets/node-graphs', join(output, 'graphs'), { recursive: true });
for (const name of [
  'procedural-field.baegraph',
  'procedural-field.export.json',
  'local-fields.baegraph',
  'local-fields.export.json',
  'tidal-light.baegraph',
  'prism-dial.baegraph',
  'camera-target.baegraph',
  'camera-grid.baegraph',
  'camera-pulse.baegraph',
  'pulse-ports.baegraph',
  'aurora.baegraph',
  'published-gradient.baegraph',
  'time-mix.export.json',
  'prism-dial.export.json',
  'pulse-ports.export.json',
]) {
  copyFileSync(join('examples', name), join(output, 'graphs', name));
}
copyFileSync(
  join(process.env.CARGO_TARGET_DIR || 'target', target, 'release/examples/graph_web.wasm'),
  join(output, 'graph.wasm'),
);
copyFileSync('LICENSE', join(output, 'LICENSE'));
const licenses = 'assets/licenses';
const notices = readdirSync(licenses)
  .filter((file) => file.endsWith('.txt'))
  .sort()
  .map((file) => file.slice(0, -4) + '\n\n' + readFileSync(join(licenses, file), 'utf8'));
writeFileSync(join(output, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n'));
