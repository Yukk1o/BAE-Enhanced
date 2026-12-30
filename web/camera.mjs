// The last seven vec4s are reserved for a camera, even on a graph with
// all 220 constant slots in use. See src/camera.rs and src/camera.wgsl.
export const cameraSlot = 226;
export const cameraRows = 7;
export const modes = {
  default: '默认视角',
  manual: '手动',
  target: '追踪标记',
  grid: '透视网格',
  pulse: '日蚀扫描波',
};
const width = 960,
  height = 540;
const deg = Math.PI / 180;
const initial = {
  position: [width / 2, height / 2, (-width * 50) / 36],
  target: [width / 2, height / 2, 0],
  focal_mm: 50,
  roll: 0,
};
export const zoom = (mm) => (mm * width) / 36;
export const focal = (px) => (px * 36) / width;
const difference = (a, b) => a.map((x, i) => x - b[i]);
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => a.map((x, i) => mix(x, b[i], t));
export const manual = ({ position, target, focal_mm, roll }) => ({
  mode: 'manual',
  position: [...position],
  target: [...target],
  focal_mm,
  roll,
});

// The desktop samples have a two-node camera with 25 linear keys, spaced
// six frames apart at 24 fps. Interpolate those same keys between samples.
function sample(mode, seconds) {
  const a = (seconds * Math.PI) / 3,
    s = Math.sin(a),
    c = Math.cos(a);
  const wave = Math.sin(2 * a);
  if (mode === 'target')
    return {
      position: [480 + 540 * c, 270 + 270 * s, -900 + 115 * wave],
      target: [480, 270, 0],
      focal_mm: focal(1170 + 210 * Math.cos(a - 0.7)),
    };
  if (mode === 'grid')
    return {
      position: [480 + 410 * s, 182 + 61 * c, -910 + 224 * c],
      target: [480, 332, 1300],
      focal_mm: focal(1080 + 80 * wave),
    };
  return {
    position: [480 + 535 * s, 160 + 67 * c, -840 + 259 * c],
    target: [480, 342, 1320],
    focal_mm: focal(1030 + 84 * wave),
  };
}
const tracks = Object.fromEntries(
  ['target', 'grid', 'pulse'].map((mode) => [
    mode,
    Array.from({ length: 25 }, (_, i) => ({ seconds: i / 4, ...sample(mode, i / 4), roll: 0 })),
  ]),
);
const isPreset = (camera) => Object.hasOwn(tracks, camera?.mode);
const cameraKeys = (camera) => (isPreset(camera) ? tracks[camera.mode] : camera?.keys);
export const duration = (camera) => (isPreset(camera) ? 6 : (camera?.duration ?? 10));
// Range inputs serialize fractional steps as decimal strings. Canonicalize
// at the playhead before comparing times or sampling a 24 fps composition.
export function playhead(camera, seconds) {
  const ticks = duration(camera) === 6 ? 24 : 100;
  return Math.round(seconds * ticks) / ticks;
}
export const animated = (camera) => cameraKeys(camera)?.length > 1;

function checkedPose(v) {
  const vector = (a) =>
    Array.isArray(a) && a.length === 3 && a.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e6);
  if (!vector(v?.position) || !vector(v?.target))
    throw Error('位置和目标点需要三个有效坐标，范围 ±1000000');
  if (Math.hypot(...difference(v.target, v.position)) < 0.001)
    throw Error('摄影机位置和目标点不能重合');
  if (!Number.isFinite(v.focal_mm) || v.focal_mm < 1 || v.focal_mm > 1000)
    throw Error('焦距范围为 1 到 1000 mm');
  const roll = v.roll === undefined ? 0 : v.roll;
  if (!Number.isFinite(roll) || Math.abs(roll) > 3600) throw Error('滚转角度范围为 ±3600°');
  return { position: [...v.position], target: [...v.target], focal_mm: v.focal_mm, roll };
}

export function checkedCamera(value) {
  const mode = value?.mode;
  if (typeof mode !== 'string' || (mode !== 'keys' && !Object.hasOwn(modes, mode)))
    throw Error('未知的预览摄影机模式');
  if (mode === 'default') return { mode };
  const offset = value.offset;
  if (offset !== undefined) {
    const valid = (a) =>
      Array.isArray(a) &&
      a.length === 3 &&
      a.every((x) => Number.isFinite(x) && Math.abs(x) <= 2e6);
    if (
      mode === 'manual' ||
      !valid(offset?.position) ||
      !valid(offset.target) ||
      !Number.isFinite(offset.focal_mm) ||
      Math.abs(offset.focal_mm) > 999 ||
      !Number.isFinite(offset.roll) ||
      Math.abs(offset.roll) > 7200
    )
      throw Error('无效的运镜偏移');
  }
  const shot = offset
    ? {
        mode,
        offset: {
          position: [...offset.position],
          target: [...offset.target],
          focal_mm: offset.focal_mm,
          roll: offset.roll,
        },
      }
    : { mode };
  if (isPreset(value)) return shot;
  const end = value.duration ?? 10;
  if (![6, 10].includes(end)) throw Error('镜头时长应为 6 或 10 秒');
  if (mode === 'manual')
    return { mode, ...(end === 6 ? { duration: 6 } : {}), ...checkedPose(value) };
  // Legacy web projects retain their original motion for playback only.
  if (!Array.isArray(value.keys) || value.keys.length < 1 || value.keys.length > 301)
    throw Error('摄影机需要 1 至 301 个关键帧');
  let previous = -1;
  const keys = value.keys.map((k) => {
    const seconds = k?.seconds;
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > end)
      throw Error('摄影机关键帧时间须在时间线内');
    const t = playhead(value, seconds);
    if (t <= previous) throw Error('请按时间顺序设置关键帧，同一帧只能有一个机位');
    previous = t;
    return { seconds: t, ...checkedPose(k) };
  });
  return { ...shot, duration: end, keys };
}

export function cameraAt(camera, seconds) {
  if (!camera || camera.mode === 'default') return { ...structuredClone(initial), active: false };
  if (camera.mode === 'manual') {
    const { mode, duration, ...pose } = camera;
    return { ...structuredClone(pose), active: true };
  }
  const keys = cameraKeys(camera);
  const t = isPreset(camera) ? seconds % 6 : seconds;
  const next = keys.findIndex((k) => k.seconds >= t);
  const a = keys[next < 0 ? keys.length - 1 : Math.max(0, next - 1)];
  const b = next < 1 ? a : keys[next];
  const f = a === b ? 0 : (t - a.seconds) / (b.seconds - a.seconds);
  const blend = (field) =>
    mix3(a[field], b[field], f).map((v, i) =>
      Math.min(1e6, Math.max(-1e6, v + (camera.offset?.[field][i] ?? 0))),
    );
  return {
    position: blend('position'),
    target: blend('target'),
    focal_mm: Math.min(
      1000,
      Math.max(1, mix(a.focal_mm, b.focal_mm, f) + (camera.offset?.focal_mm ?? 0)),
    ),
    roll: Math.min(3600, Math.max(-3600, mix(a.roll, b.roll, f) + (camera.offset?.roll ?? 0))),
    active: true,
  };
}

export function switchMode(camera, mode, seconds) {
  if (mode === 'manual') return still(camera, cameraAt(camera, seconds));
  if (!Object.hasOwn(modes, mode)) throw Error('请选择预览镜头');
  return { mode };
}

// Freezing a shot must preserve its frame rate and the time of the effect.
function still(camera, pose) {
  return checkedCamera({ ...manual(pose), duration: duration(camera) });
}

// Edits affect the entire shot. Keep a single adjustment, even on a
// legacy project. The motion samples themselves are never rewritten.
export function setPose(camera, seconds, pose) {
  if (!cameraKeys(camera)) return still(camera, pose);
  const base = cameraAt({ ...camera, offset: undefined }, seconds);
  const v = checkedPose(pose);
  return checkedCamera({
    ...camera,
    offset: {
      position: difference(v.position, base.position),
      target: difference(v.target, base.target),
      focal_mm: v.focal_mm - base.focal_mm,
      roll: v.roll - base.roll,
    },
  });
}

// Local +Z points at the target. Local +Y points down in BAE.
// At a vertical look direction keep local X horizontal. If two interpolated
// positions cross exactly, use +Z for that sample to keep the matrix finite.
function basis(pose) {
  const [dx, dy, dz] = difference(pose.target, pose.position);
  const distance = Math.hypot(dx, dy, dz),
    h = Math.hypot(dx, dz);
  const forward = distance ? [dx / distance, dy / distance, dz / distance] : [0, 0, 1];
  const x = h ? [dz / h, 0, -dx / h] : [1, 0, 0];
  const y = [forward[1] * x[2], forward[2] * x[0] - forward[0] * x[2], -forward[1] * x[0]];
  const c = Math.cos(pose.roll * deg),
    s = Math.sin(pose.roll * deg);
  return [x.map((v, i) => c * v + s * y[i]), y.map((v, i) => c * v - s * x[i]), forward];
}

export function uniforms(pose) {
  const rows = new Float32Array(cameraRows * 4);
  const p = pose.position;
  basis(pose).forEach((v, i) => {
    rows.set(v, 4 * i);
    rows[4 * i + 3] = p[i];
    rows.set(v, 12 + 4 * i);
    rows[15 + 4 * i] = -(v[0] * p[0] + v[1] * p[1] + v[2] * p[2]);
  });
  rows.set([width, height, zoom(pose.focal_mm), Number(pose.active)], 24);
  return rows;
}

export function navigate(pose, kind, dx, dy, viewWidth) {
  const next = manual(pose);
  const [x, y, z] = difference(pose.position, pose.target);
  const distance = Math.hypot(x, y, z) || 1;
  if (kind === 'pan') {
    const [right, down] = basis(pose);
    const scale = (distance * width) / (viewWidth * zoom(pose.focal_mm));
    const move = right.map((v, i) => (v * dx + down[i] * dy) * scale);
    next.position = difference(pose.position, move);
    next.target = difference(pose.target, move);
  } else if (kind === 'dolly') {
    const d = Math.min(1e6, Math.max(0.01, distance * Math.exp(dy * 0.0015)));
    next.position = mix3(pose.target, pose.position, d / distance);
  } else {
    const yaw = Math.atan2(x, -z) + (dx * Math.PI) / viewWidth;
    const pitch = Math.max(
      -89.95 * deg,
      Math.min(89.95 * deg, Math.atan2(y, Math.hypot(x, z)) - (dy * Math.PI) / viewWidth),
    );
    const r = distance * Math.cos(pitch);
    const delta = [r * Math.sin(yaw), distance * Math.sin(pitch), -r * Math.cos(yaw)];
    next.position = pose.target.map((v, i) => v + delta[i]);
  }
  return next;
}
