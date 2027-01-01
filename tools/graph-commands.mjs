// Explicit request in, JSON response out. No write or project handle.
import { readFileSync } from 'node:fs';
import { inspect, edit } from '../web/graph-commands.mjs';

const [, , name, path] = process.argv;
let response;
if (!['inspect', 'edit'].includes(name) || process.argv.length > 4) {
  response = { ok: false, error: { code: 'E_USAGE', path: '$', message: 'Expected inspect|edit [request.json]' } };
} else {
  try {
    const text = readFileSync(path || 0, 'utf8').replace(/^\uFEFF/, '');
    response = (name === 'inspect' ? inspect : edit)(JSON.parse(text));
  } catch {
    response = { ok: false, error: { code: 'E_JSON', path: '$', message: 'Unreadable UTF-8 JSON request' } };
  }
}
process.stdout.write(JSON.stringify(response) + '\n');
if (!response.ok) process.exitCode = 1;
