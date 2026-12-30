import assert from 'node:assert/strict';
import {
  animated,
  cameraAt,
  cameraSlot,
  checkedCamera,
  duration,
  focal,
  navigate,
  playhead,
  setPose,
  switchMode,
  uniforms,
  zoom,
} from '../_site/camera.mjs';

const near = (a, b, epsilon = 1e-5) => assert(Math.abs(a - b) < epsilon, a + ' differs from ' + b);
const point = (rows, world, i) =>
  rows[12 + i * 4 + 3] + world.reduce((sum, x, j) => sum + x * rows[12 + i * 4 + j], 0);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
function basis(pose) {
  const rows = uniforms(pose);
  assert.equal(rows.length, 28);
  assert(rows.every(Number.isFinite));
  for (let i = 0; i < 3; i++) {
    const axis = rows.slice(i * 4, i * 4 + 3);
    for (let j = 0; j < 3; j++) near(dot(axis, rows.slice(j * 4, j * 4 + 3)), Number(i === j));
    near(point(rows, pose.position, i), 0, 0.001);
    near(rows[i * 4 + 3], pose.position[i], 0.001);
  }
  near(point(rows, pose.target, 0), 0, 0.001);
  near(point(rows, pose.target, 1), 0, 0.001);
  assert(point(rows, pose.target, 2) > 0);
  near(rows[26], zoom(pose.focal_mm), 0.001);
  assert.equal(rows[27], Number(pose.active));
  return rows;
}

export async function cameraTests(app, call) {
  const original = await call('graph_get');
  assert.match((await call('camera_set', { camera: { mode: 'grid' } })).error, /摄影机/);
  assert.equal(app.status().revision, original.revision);
  for (const mode of ['grid', 'pulse', 'target']) {
    await call('graph_template', { name: 'camera-' + mode });
    const c = app.current.camera;
    assert.equal(c.mode, mode);
    assert(animated(c));
    for (let f = 0; f < 144; f++) {
      const t = f / 24;
      assert.equal(playhead(c, Number(t.toFixed(12))), t);
      const pose = cameraAt(c, t);
      basis(pose);
      assert(pose.active);
    }
    assert.deepEqual(cameraAt(c, 0), cameraAt(c, 6));
    const edit = setPose(c, 1.5, { ...cameraAt(c, 1.5), roll: 15 });
    assert.equal(edit.mode, mode);
    assert(animated(edit));
    assert.equal(edit.keys, undefined);
    assert.equal(cameraAt(edit, 1.5).roll, 15);
    assert.deepEqual(cameraAt(edit, 1.75), { ...cameraAt(c, 1.75), roll: 15 });
    const p = cameraAt(edit, 1.5);
    p.position[0] += 143;
    p.focal_mm += 2;
    const shifted = setPose(edit, 1.5, p);
    for (const t of [0, 1.5, 1.75, 5.75]) {
      near(cameraAt(shifted, t).position[0] - cameraAt(c, t).position[0], 143);
      near(cameraAt(shifted, t).focal_mm - cameraAt(c, t).focal_mm, 2);
    }
    assert.equal(duration(switchMode(c, 'manual', 143 / 24)), 6);
    assert.throws(() => app.plugin(), /摄影机/);
  }
  const target = app.current;
  const lens = target.camera;
  const pose = cameraAt(lens, 0);
  assert.deepEqual(pose.position, [1020, 270, -900]);
  const rows = basis(pose);
  // Independent pinhole projection of the .bae marker in the first frame.
  const marker = [480, 270, 620];
  const u = 480 + (rows[26] * point(rows, marker, 0)) / point(rows, marker, 2);
  const expected = 480 + (zoom(pose.focal_mm) * 540 * 620) / (540 * 540 + 900 * 1520);
  near(u, expected, 0.001);
  const old = app.preview().values.slice(cameraSlot).flat().map(Math.fround);
  const inactive = cameraAt({ mode: 'default' }, 2);
  const base = basis(inactive);
  assert.equal(old.length, base.length);
  base.forEach((x, i) => near(x, old[i]));
  const rolled = basis({ ...inactive, active: true, roll: 90 });
  near(rolled[0], 0);
  near(rolled[1], 1);
  near(rolled[4], -1);
  const vertical = { ...inactive, target: [480, 500, inactive.position[2]] };
  basis(vertical);
  const pushed = navigate(vertical, 'dolly', 0, -100, 300);
  near(pushed.position[2], vertical.position[2]);
  near(pushed.position[0], vertical.position[0]);
  const distance = (p) => Math.hypot(...p.position.map((x, i) => x - p.target[i]));
  const orbit = navigate(pose, 'orbit', 20, -11, 300);
  const pan = navigate(pose, 'pan', 20, -11, 300);
  for (const c of [orbit, pan]) near(distance(c), distance(pose));
  assert.deepEqual(orbit.target, pose.target);
  assert.notDeepEqual(pan.target, pose.target);
  assert(distance(navigate(pose, 'dolly', 0, -100, 300)) < distance(pose));
  near(focal(zoom(63.8)), 63.8);
  assert.throws(() => switchMode(lens, 'keys', 0));
  const legacy = checkedCamera({
    mode: 'keys',
    duration: 6,
    keys: [
      { seconds: 0, ...inactive },
      { seconds: 2, ...pose, roll: 90 },
    ],
  });
  near(cameraAt(legacy, 1).roll, 45);
  near(cameraAt(legacy, 1).position[0], 750);
  const restored = setPose(legacy, 1, { ...cameraAt(legacy, 1), roll: 50 });
  assert.deepEqual(restored.keys, legacy.keys);
  near(cameraAt(restored, 2).roll, 95);
  const beforeLegacy = app.status().revision;
  assert((await call('camera_set', { camera: legacy })).error);
  assert.equal(app.status().revision, beforeLegacy);
  app.load({ ...target, camera: legacy });
  assert.deepEqual(app.current.camera, legacy);
  app.undo();
  const second = setPose(lens, 0, { ...pose, roll: 90 });
  const prior = app.status().revision;
  await call('camera_set', { camera: second });
  assert.equal(app.status().revision, prior + 1);
  assert.equal(app.current.graph, target.graph);
  assert.deepEqual((await call('graph_get')).camera, second);
  assert.deepEqual(app.current.options, target.options);
  const before = app.status().revision;
  const moved = switchMode(second, 'manual', 1);
  for (const camera of [
    { mode: 'other' },
    { mode: 'keys', keys: [] },
    { mode: 'keys', keys: [...legacy.keys].reverse() },
    { ...legacy, keys: [...legacy.keys, legacy.keys[1]] },
    { ...second, offset: null },
    { ...second, offset: { ...second.offset, roll: Infinity } },
    { ...moved, target: moved.position },
    { ...moved, position: [1, 2] },
    { ...moved, focal_mm: 0 },
    { ...moved, roll: Infinity },
  ]) {
    assert.throws(() => checkedCamera(camera));
    assert((await call('camera_set', { camera })).error);
    assert.equal(app.status().revision, before);
  }
  await call('graph_undo');
  assert.deepEqual(app.current.camera, lens);
  app.redo();
  assert.deepEqual(app.current.camera, second);
  const saved = JSON.parse(JSON.stringify(app.current));
  await call('graph_replace', { graph: saved.graph });
  assert.deepEqual(app.current.camera, { mode: 'default' });
  await call('graph_replace', saved);
  assert.deepEqual(app.current, saved);
  const prev = app.status().revision;
  assert((await call('graph_replace', { ...saved, camera: { mode: 'bad' } })).error);
  assert.equal(app.status().revision, prev);
  assert.match((await call('plugin_export')).error, /摄影机/);
  await call('node_remove', { id: 'camera' });
  assert.equal(app.current.camera, undefined);
  app.undo();
  assert.deepEqual(app.current.camera, second);
  console.log(
    'Web camera projection, preview motion, controls, persistence and tool operations OK',
  );
}
