// Explicit request in, JSON response out. No write or project handle.
import { readFileSync } from 'node:fs';
import { inspect, edit, discover } from '../web/graph-commands.mjs';

const [, , name, path] = process.argv;
const commands = new Map([['inspect', inspect], ['edit', edit], ['discover', discover]]);
let response;
if (!commands.has(name) || process.argv.length > 4) {
  response = { ok: false, error: { code: 'E_USAGE', path: '$', message: 'Expected inspect|edit|discover [request.json]' } };
} else {
  try {
    const text = readFileSync(path || 0, 'utf8').replace(/^\uFEFF/, '');
    response = commands.get(name)(JSON.parse(text));
  } catch {
    response = { ok: false, error: { code: 'E_JSON', path: '$', message: 'Unreadable UTF-8 JSON request' } };
  }
}
process.stdout.write(JSON.stringify(response) + '\n');
if (!response.ok) process.exitCode = 1;
