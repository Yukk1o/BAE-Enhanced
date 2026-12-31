// Drives scripts/PlanarAnchor.jsx inside a real BAE over MCP: node tests/planar-anchor.mjs path/to/bae.exe
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

if (!process.argv[2]) throw Error('usage: node tests/planar-anchor.mjs path/to/bae.exe');
const exe = resolve(process.argv[2]);
const source = await readFile(new URL('../scripts/PlanarAnchor.jsx', import.meta.url), 'utf8');
const home = await mkdtemp(join(tmpdir(), 'planar-anchor-'));

async function host(use) {
  const app = spawn(exe, ['--safe-mode', 'mcp', '--no-autosave', '--name', 'anchor'], {
    env: { ...process.env, BAE_HOME: home },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const lines = createInterface({ input: app.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function send(method, params) {
    app.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n');
    const { value, done } = await lines.next();
    if (done) throw Error('BAE has gone');
    const reply = JSON.parse(value);
    if (reply.error) throw Error(JSON.stringify(reply.error));
    return reply.result;
  }
  await send('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'planar-anchor-test', version: '1' },
  });
  app.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized","params":{}}\n');
  try {
    // The script's last expression, with the panel and the helpers below at hand.
    await use(async (body) => {
      const args = { source: `${helpers}\n(function () {${body}\n})();` };
      const reply = await send('tools/call', { name: 'script_run', arguments: args });
      const text = reply.content[0].text;
      assert(!reply.isError, text);
      const report = JSON.parse(text).output;
      assert(!report.error, `${report.error}\n${body}`);
      return report.result;
    });
  } finally {
    app.stdin.end();
    if (app.exitCode === null) await once(app, 'exit');
  }
}

const helpers = `
function open() {
  var panel = new Panel('');
  (function () {${source}
  }).call(panel);
  return panel;
}
function named(owner, name) {
  for (var i = 0; i < owner.children.length; i++) {
    var c = owner.children[i], found = c.name === name ? c : named(c, name);
    if (found) return found;
  }
  return null;
}
function tell(c, type, x, y) {
  var all = (c._listeners && c._listeners[type]) || [];
  for (var i = 0; i < all.length; i++) all[i].call(c, { type: type, clientX: x, clientY: y });
}
function click(panel, x, y) {
  tell(named(panel, 'pad'), 'mousedown', x, y);
  tell(named(panel, 'pad'), 'mouseup', x, y);
}
function planar(panel, on) {
  var box = named(panel, 'planar');
  if (box.value !== on) box.notify('onClick');
}
function type(panel, name, text) {
  var field = named(panel, name);
  field.text = text;
  field.onChanging();
  field.onChange();
}
function comp(aspect) {
  var c = app.project.items.addComp('Anchor', 1920, 1080, aspect || 1, 4, 24);
  c.openInViewer();
  return c;
}
function choose(layer) {
  var c = layer.containingComp;
  for (var i = 1; i <= c.numLayers; i++) c.layer(i).selected = false;
  layer.selected = true;
}
// Turned about every axis, under a parent that is turned and stretched too.
function turned(c, aspect) {
  var parent = c.layers.addNull();
  parent.name = 'Parent';
  parent.threeDLayer = true;
  parent.position.setValue([700, 420, 90]);
  parent.scale.setValue([130, 70, 90]);
  parent.orientation.setValue([15, 40, 25]);
  var layer = c.layers.addSolid([1, 0, 0], 'Card', 400, 200, aspect || 1);
  layer.threeDLayer = true;
  layer.parent = parent;
  layer.anchorPoint.setValue([200, 100, 40]);
  layer.position.setValue([120, -60, 35]);
  layer.scale.setValue([120, 60, 80]);
  layer.orientation.setValue([20, 35, 10]);
  layer.xRotation.setValue(30);
  layer.yRotation.setValue(-50);
  layer.rotation.setValue(15);
  choose(layer);
  return layer;
}
// Where three corners are in the world, by the expression engine.
function corners(layer, time) {
  var c = layer.containingComp, probe = c.layers.addNull(), out = [];
  probe.threeDLayer = true;
  var points = [[0, 0, 0], [400, 0, 0], [0, 200, 0]];
  for (var i = 0; i < 3; i++) {
    probe.position.expression = 'thisComp.layer("' + layer.name + '").toWorld([' + points[i] + ']);';
    out = out.concat(probe.position.valueAtTime(time || 0, false));
  }
  probe.remove();
  choose(layer);
  return out;
}
`;

function still(before, after, what) {
  assert.equal(before.length, 9);
  before.forEach((v, i) => assert(Math.abs(v - after[i]) < 1e-6, `${what}: ${v} → ${after[i]}`));
}

// The 400 × 200 layer is 116 × 58 in the pad.
const X = [26, 84, 142],
  Y = [31, 60, 89];

try {
  await host(async (run) => {
    // Nine presets: X and Y land on the layer's own points; Z stays when held, else is on the plane.
    for (const held of [true, false])
      for (const [aspect, own] of [[1, 1], [2, 1], [1, 2]]) {
        const all = await run(`
          var c = comp(${aspect}), layer = turned(c, ${own}), panel = open(), out = [];
          planar(panel, ${held});
          var x = ${JSON.stringify(X)}, y = ${JSON.stringify(Y)};
          for (var i = 0; i < 9; i++) {
            layer.anchorPoint.setValue([170, 80, 40]);
            var before = corners(layer);
            click(panel, x[i % 3], y[Math.floor(i / 3)]);
            out.push({ at: layer.anchorPoint.value, before: before, after: corners(layer) });
          }
          return out;`);
        all.forEach(({ at, before, after }, i) => {
          assert.deepEqual(at, [(i % 3) * 200, Math.floor(i / 3) * 100, held ? 40 : 0]);
          still(before, after, `preset ${i}, held ${held}, pixel aspects ${aspect}, ${own}`);
        });
      }

    // The Z field is off and locked; writing past that changes nothing. Switched off, Z moves again.
    const z = await run(`
      var layer = turned(comp()), panel = open();
      planar(panel, true);
      var field = named(panel, 'z'), lock = named(panel, 'lock'), out = {};
      out.held = [field.enabled, lock.visible, lock.helpTip !== '', field.text];
      type(panel, 'z', '99');
      out.kept = layer.anchorPoint.value;
      type(panel, 'x', '12.5');
      out.typed = layer.anchorPoint.value;
      planar(panel, false);
      out.free = [field.enabled, lock.visible];
      out.before = corners(layer);
      type(panel, 'z', '99');
      out.moved = layer.anchorPoint.value;
      out.after = corners(layer);
      return out;`);
    assert.deepEqual(z.held, [false, true, true, '40']);
    assert.deepEqual(z.kept, [200, 100, 40]);
    assert.deepEqual(z.typed, [12.5, 100, 40]);
    assert.deepEqual(z.free, [true, false]);
    assert.deepEqual(z.moved, [12.5, 100, 99]);
    still(z.before, z.after, 'typed Z');

    // A drag of the anchor point: one move by as much as the pointer, and none for a plain press.
    const drag = await run(`
      var layer = turned(comp()), panel = open(), pad = named(panel, 'pad'), out = {};
      planar(panel, true);
      layer.anchorPoint.setValue([110.25, 50.5, 40]);
      out.before = corners(layer);
      click(panel, 60, 46);
      out.pressed = layer.anchorPoint.value;
      tell(pad, 'mousedown', 60, 46);
      for (var x = 61; x <= 69; x++) {
        tell(pad, 'mousemove', x, 46);
        if (layer.anchorPoint.value[2] !== 40) throw new Error('Z moved');
      }
      tell(pad, 'mouseup', 69, 46);
      out.at = layer.anchorPoint.value;
      out.after = corners(layer);
      return out;`);
    assert.deepEqual(drag.pressed, [110.25, 50.5, 40]);
    assert.deepEqual(drag.at, [141, 51, 40]);
    still(drag.before, drag.after, 'drag');

    // Keyframes. An animated anchor point gets one at this time, with the Z it has there.
    const keyed = await run(`
      var c = comp(), layer = turned(c), panel = open(), a = layer.anchorPoint, out = {};
      planar(panel, true);
      a.setValueAtTime(0, [200, 100, 0]);
      a.setValueAtTime(2, [200, 100, 80]);
      c.time = 1;
      out.z = a.value[2];
      out.before = corners(layer, 1);
      click(panel, 26, 89);
      out.keys = [a.numKeys, a.keyValue(1), a.keyValue(2), a.keyValue(3)];
      out.after = corners(layer, 1);
      return out;`);
    assert.deepEqual(keyed.keys, [3, [200, 100, 0], [0, 200, keyed.z], [200, 100, 80]]);
    still(keyed.before, keyed.after, 'animated anchor point');

    // An animated Position goes along as a whole, its easing kept: no frame moves.
    for (const separate of [false, true]) {
      const path = await run(`
        var c = comp(), layer = turned(c), panel = open(), p = layer.position, out = { before: [], after: [] };
        p.setValueAtTime(0, [0, 0, 0]);
        p.setValueAtTime(1, [300, 50, -80]);
        p.setValueAtTime(3, [100, 400, 60]);
        p.setInterpolationTypeAtKey(2, KeyframeInterpolationType.HOLD);
        if (${separate}) p.dimensionsSeparated = true;
        c.time = 0.5;
        for (var t = 0; t <= 4; t += 0.5) out.before.push(corners(layer, t));
        planar(panel, true);
        click(panel, 142, 31);
        for (t = 0; t <= 4; t += 0.5) out.after.push(corners(layer, t));
        out.at = layer.anchorPoint.value;
        out.keys = ${separate} ? layer.property('ADBE Transform Group').property('ADBE Position_0').numKeys : p.numKeys;
        return out;`);
      assert.deepEqual(path.at, [400, 0, 40]);
      assert.equal(path.keys, 3);
      path.before.forEach((b, i) => still(b, path.after[i], `frame ${i * 12}, separate ${separate}`));
    }

    // 2D layers: no switch, no Z field, only X and Y.
    const flat = await run(`
      var c = comp(), layer = c.layers.addSolid([1, 0, 0], 'Flat', 400, 200, 1), panel = open(), out = {};
      layer.rotation.setValue(33);
      layer.scale.setValue([150, 40]);
      choose(layer);
      planar(panel, false);
      out.shown = [named(panel, 'planar').visible, named(panel, 'z').parent.visible];
      out.before = corners(layer);
      click(panel, 26, 89);
      out.at = layer.anchorPoint.value;
      out.after = corners(layer);
      return out;`);
    assert.deepEqual(flat.shown, [false, false]);
    assert.deepEqual(flat.at, [0, 200, 0]);
    still(flat.before, flat.after, '2D');

    // What cannot be made up for is left alone, and said.
    for (const [what, set] of [
      ['locked', 'layer.locked = true;'],
      ['expression', "layer.position.expression = 'value';"],
      ['auto-orient', 'layer.autoOrient = AutoOrientType.ALONG_PATH;'],
    ]) {
      const [anchor, position, note] = await run(`
        var layer = turned(comp()), panel = open();
        ${set}
        click(panel, 26, 31);
        return [layer.anchorPoint.value, layer.position.value, named(panel, 'note').text];`);
      assert.deepEqual([anchor, position], [[200, 100, 40], [120, -60, 35]], what);
      assert.match(note, /Card/, what);
    }
    await run(`planar(open(), true);`);
  });

  // The switch is the user's: still on in the next run.
  await host(async (run) => {
    assert.equal(await run(`return named(open(), 'planar').value;`), true);
  });
  console.log('Planar anchor OK: presets, drag, numbers, keyframes, parents, pixel aspect, 2D, saved switch');
} finally {
  await rm(home, { recursive: true, force: true });
}
