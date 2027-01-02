// Run after build-web.mjs. File URLs cannot fetch sibling Wasm or graph files,
// so package the existing editor and its built-in examples in one document.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { templates } from '../web/graph.mjs';

const site = new URL('../_site/', import.meta.url);
const local = process.argv[2] === 'local-fields';
const read = (name) => readFileSync(new URL(name, site));
const data = (type, bytes) => `data:${type};base64,${bytes.toString('base64')}`;
const modules = {};
const graphs = {};
for (const key of Object.keys(templates)) {
  const stem = key === 'dusk' ? 'compact-gradient' : key;
  graphs[`./graphs/${stem}.baegraph`] = data('application/json', read(`graphs/${stem}.baegraph`));
}
for (const file of readdirSync(new URL('graphs/', site))) {
  if (file.endsWith('.export.json') && Object.hasOwn(templates, file.slice(0, -12)))
    graphs[`./graphs/${file}`] = data('application/json', read(`graphs/${file}`));
}
for (const file of readdirSync(new URL('../web/', import.meta.url))) {
  if (!file.endsWith('.mjs')) continue;
  let source = read(file).toString().replaceAll("from './", "from 'field/");
  if (file === 'runtime-enhanced-examples.mjs') {
    source = `const graphs = ${JSON.stringify(graphs)};\n` +
      source.replace("fetch('./graphs/' + file)", "fetch(graphs['./graphs/' + file])");
  }
  if (file === 'runtime-enhanced.mjs') {
    source = source
      .replace("fetch('./graph.wasm')", `fetch('${data('application/wasm', read('graph.wasm'))}')`)
      .replace("key : 'tidal-light'", `template : '${local ? 'local-fields' : 'procedural-field'}'`);
  }
  if (source.includes("fetch('./") || source.includes("from './"))
    throw Error(`Unbundled dependency in ${file}`);
  modules[`field/${file}`] = data('text/javascript', Buffer.from(source));
}
const html = read('index.html').toString()
  .replaceAll('./mark.svg', data('image/svg+xml', read('mark.svg')))
  .replace('./LICENSE', data('text/plain', read('LICENSE')))
  .replace('./THIRD-PARTY-NOTICES.txt', data('text/plain', read('THIRD-PARTY-NOTICES.txt')))
  .replace(/<link rel="stylesheet" href="\.\/([\w-]+\.css)" \/>/g,
    (_, file) => `<style>${read(file)}</style>`)
  .replace('<script type="module" src="./runtime-enhanced.mjs"></script>',
    `<script type="importmap">${JSON.stringify({ imports: modules })}</script>
     <script type="module">import 'field/runtime-enhanced.mjs';</script>`);
if (!html.includes('type="importmap"') || /(?:href|src)="\.\//.test(html))
  throw Error('Incomplete standalone HTML');
writeFileSync(new URL(local ? 'Local-Fields.html' : 'Wave-Field.html', site), html);
