import {
  assert,
  checkedValue,
  describe,
  fieldType,
  order,
  value,
  wireKey,
} from './particle-graph.mjs';
import { checkGraph } from './particle-bundle.mjs';
export const fps = 30;
export const maxParticles = 6000;
const dt = 1 / fps,
  rad = Math.PI / 180;
const clamp = (x) => Math.min(1, Math.max(0, x));
const mix = (a, b, x) => a + (b - a) * x;
export function random(seed, id, channel) {
  let x =
    Math.imul(seed, 0x1b873593) ^ Math.imul(id + 1, 0x85ebca6b) ^ Math.imul(channel, 0xc2b2ae35);
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
function field(fn, per = false) {
  let previous, cache;
  const read = (c) => {
    if (previous !== c) {
      cache = fn(c);
      previous = c;
    }
    return cache;
  };
  read.per = per;
  return read;
}
function constrain(p, read, global) {
  if (!read) return undefined;
  if (global && read.per) throw Error('「' + p.name + '」每帧只接受一个值，不能直接连接逐粒子属性');
  return field((c) => checkedValue(p, read(c)), read.per);
}
const age = ({ p, t }) => (p ? clamp((t - p.birth) / p.life) : 0);
const attributes = {
  age,
  index: (c) => c.p?.id ?? 0,
  speed: (c) => Math.hypot(c.p?.vx ?? 0, c.p?.vy ?? 0),
  x: (c) => c.p?.x ?? 0,
  y: (c) => c.p?.y ?? 0,
  heading: (c) => Math.atan2(c.p?.vy ?? 0, c.p?.vx ?? 0) / rad,
};
function operation(op, i) {
  const kind = op.kind,
    per = Object.values(i).some((f) => f?.per);
  const scalar = (fn) => ({ value: field(fn, per) });
  const instance = (cost) => {
    assert(cost <= 96, '单个实例最多绘制 96 个部件');
    return { instance: { kind, i, cost } };
  };
  switch (kind) {
    case 'source':
      return { particles: [{ source: i, steps: [] }] };
    case 'combine': {
      const branches = [...(i.a ?? []), ...(i.b ?? [])];
      assert(branches.length <= 32, '合并后最多支持 32 路发射');
      return { particles: branches };
    }
    case 'launch':
    case 'force':
    case 'drag':
    case 'vortex':
    case 'scatter':
    case 'style':
      return {
        particles: i.particles?.map((b) => ({
          source: b.source,
          steps: [...b.steps, { kind, i }],
        })),
      };
    case 'disk':
    case 'star':
    case 'ring':
    case 'sprite':
      return instance(1);
    case 'stack':
      return instance(1 + (i.a?.cost ?? 0) + (i.b?.cost ?? 0));
    case 'switch_shape':
      return instance(1 + Math.max(i.a?.cost ?? 0, i.b?.cost ?? 0));
    case 'transform':
      return instance(1 + (i.instance?.cost ?? 0));
    case 'attributes':
      return Object.fromEntries(
        Object.entries(attributes).map(([name, read]) => [name, field(read, true)]),
      );
    case 'clock':
      return scalar((c) => c.t);
    case 'scalar':
      return scalar(i.n);
    case 'random':
      return { value: field((c) => random(i.seed(c), c.p?.id ?? 0, 8), true) };
    case 'add':
      return scalar((c) => i.a(c) + i.b(c));
    case 'multiply':
      return scalar((c) => i.a(c) * i.b(c));
    case 'sine':
      return scalar((c) => 0.5 + 0.5 * Math.sin(Math.PI * 2 * i.phase(c) * i.frequency(c)));
    case 'measure':
      return i.x ? scalar(i.x) : {};
    case 'map':
      return scalar((c) => {
        const x = mix(i.low(c), i.high(c), clamp(i.x(c)));
        return op.unit === 'integer' ? Math.round(x) : x;
      });
    case 'swatch':
      return { color: i.tint };
    case 'blend':
      return {
        color: field((c) => {
          const a = i.a(c),
            b = i.b(c),
            t = clamp(i.factor(c));
          return a.map((v, k) => mix(v, b[k], t));
        }, per),
      };
    case 'bitmap':
    case 'render':
    case 'glow':
    case 'over':
      return { image: { kind, i, src: op.image } };
    default:
      throw Error('此节点尚未实现求值');
  }
}
export function compileGraph(graph, preview = null) {
  checkGraph(graph);
  let display, fallback, selected;
  const images = new Set();
  function compile(g, bindings, path) {
    const sockets = new Map(),
      links = new Map(g.connections.map((e) => [wireKey(e.to), wireKey(e.from)]));
    let out;
    for (const n of order(g)) {
      const op = n.operation,
        i = {};
      if (op.kind === 'bitmap' && op.image) images.add(op.image);
      for (const p of describe(op).inputs) {
        const connected = links.get(n.id + ':' + p.key);
        let v = sockets.get(connected);
        if (fieldType(p)) {
          if (!v && p.default !== undefined) {
            const raw = value(n, p);
            v = field(() => raw);
          }
          const global =
            op.kind === 'glow' || (op.kind === 'source' && ['seed', 'rate'].includes(p.key));
          v = constrain(p, v, global);
        }
        i[p.key] = v;
      }
      if (op.kind === 'outlet') {
        out = i;
        continue;
      }
      if (op.kind === 'display') {
        display = i.image;
        continue;
      }
      const result =
        op.kind === 'inlet'
          ? bindings
          : op.kind === 'bundle'
            ? compile(op.body, i, [...path, n.id])
            : operation(op, i);
      for (const p of describe(op).outputs) {
        const v = result[p.key];
        sockets.set(n.id + ':' + p.key, v);
        if (!path.length && p.type === 'image') fallback = v;
        if (
          n.id === preview?.node &&
          p.key === preview.port &&
          path.join('/') === (preview.path ?? []).join('/')
        )
          selected = { type: p.type, v };
      }
    }
    return out;
  }
  compile(graph, {}, []);
  const image = graph.nodes.some((n) => n.operation.kind === 'display') ? display : fallback;
  return { image, selected, images };
}

function rotate(p, angle) {
  const cos = Math.cos(angle),
    sin = Math.sin(angle),
    vx = p.vx;
  p.vx = vx * cos - p.vy * sin;
  p.vy = vx * sin + p.vy * cos;
}
function birth(f, id, t) {
  const seed = f.seed({ t }),
    p = { id, birth: t, seed, x: 0, y: 0, vx: 0, vy: 0, life: 1 },
    c = { t, p };
  p.life = f.life(c);
  const r = Math.sqrt(random(seed, id, 0)) * f.radius(c),
    a = random(seed, id, 1) * 2 * Math.PI;
  p.x = f.x(c) + r * Math.cos(a);
  p.y = f.y(c) + r * Math.sin(a);
  return p;
}
function advance(p, steps, t) {
  for (const { kind, i } of steps) {
    const c = { t, p };
    switch (kind) {
      case 'launch':
        if (p.birth === t) {
          const a = (i.angle(c) + i.spread(c) * (random(p.seed, p.id, 2) - 0.5)) * rad,
            v = i.speed(c);
          p.vx += v * Math.cos(a);
          p.vy += v * Math.sin(a);
        }
        break;
      case 'force':
        p.vx += i.x(c) * dt;
        p.vy += i.y(c) * dt;
        break;
      case 'drag': {
        const d = Math.exp(-i.drag(c) * dt);
        p.vx *= d;
        p.vy *= d;
        break;
      }
      case 'vortex':
        rotate(p, i.turn(c) * dt * rad);
        break;
      case 'scatter': {
        const u = t * i.frequency(c) * 2 * Math.PI,
          f = i.force(c) * dt;
        p.vx += Math.cos(u + random(p.seed, p.id, 3) * 2 * Math.PI) * f;
        p.vy += Math.sin(u + random(p.seed, p.id, 4) * 2 * Math.PI) * f;
        break;
      }
      case 'style':
        p.style = i;
        break;
    }
  }
  p.x += p.vx * dt;
  p.y += p.vy * dt;
}
// State belongs to this compiled graph only. Seeking backward rebuilds it from step zero.
export function simulation() {
  let states = new WeakMap();
  function branch(plan, step) {
    let s = states.get(plan);
    if (!s || step < s.step) {
      s = { next: 0, step: 0, carry: 0, live: [] };
      states.set(plan, s);
    }
    while (s.step < step) {
      const t = s.step / fps;
      s.carry += plan.source.rate({ t }) * dt;
      const count = Math.floor(s.carry + 1e-9);
      s.carry -= count;
      for (let j = 0; j < count; j++) s.live.push(birth(plan.source, s.next++, t));
      for (const p of s.live) advance(p, plan.steps, t);
      s.step++;
      s.live = s.live.filter((p) => s.step / fps - p.birth < p.life - 1e-9);
    }
    return s.live;
  }
  return {
    sample(plans = [], step) {
      assert(Number.isInteger(step) && step >= 0 && step <= fps * 10, '时间超出 10 秒实验预览');
      const particles = [];
      try {
        for (const plan of plans ?? []) {
          const live = branch(plan, step);
          assert(
            particles.length + live.length <= maxParticles,
            '超过 ' + maxParticles + ' 颗粒子的预览上限，请降低发射率或寿命',
          );
          particles.push(...live);
        }
      } catch (e) {
        states = new WeakMap();
        throw e;
      }
      return particles;
    },
  };
}
