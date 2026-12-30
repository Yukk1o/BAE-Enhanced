import { assert, typeLabels } from './particle-graph.mjs';
import { compileGraph, fps, maxParticles, simulation } from './particle-simulation.mjs';
const rad = Math.PI / 180;
const css = ([r, g, b, a]) =>
  'rgba(' + [Math.round(255 * r), Math.round(255 * g), Math.round(255 * b), a].join(',') + ')';
const white = [1, 1, 1, 1];
const previewParticle = { id: 5, seed: 37, x: 0, y: 0, vx: 80, vy: 35, birth: 0, life: 4 };
function circle(ctx, r) {
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
}
export function drawInstance(ctx, shape, c, texture) {
  if (!shape) {
    ctx.fillStyle = '#ebf6ff';
    circle(ctx, 0.5);
    ctx.fill();
    return;
  }
  const { kind, i } = shape;
  const draw = (s) => {
    if (s) drawInstance(ctx, s, c, texture);
  };
  ctx.save();
  try {
    if (i.width) ctx.scale(i.width(c), 1);
    if (i.tint) ctx.fillStyle = ctx.strokeStyle = css(i.tint(c));
    switch (kind) {
      case 'disk': {
        const softness = i.soft(c);
        if (softness > 0.001) {
          const g = ctx.createRadialGradient(0, 0, (1 - softness) * 0.5, 0, 0, 0.5);
          const color = i.tint(c);
          g.addColorStop(0, css(color));
          g.addColorStop(1, css([...color.slice(0, 3), 0]));
          ctx.fillStyle = g;
        }
        circle(ctx, 0.5);
        ctx.fill();
        break;
      }
      case 'star': {
        const count = i.points(c),
          inner = i.inner(c) * 0.5;
        ctx.beginPath();
        for (let j = 0; j < count * 2; j++) {
          const a = (Math.PI * j) / count,
            r = j % 2 ? inner : 0.5;
          ctx.lineTo(Math.sin(a) * r, -Math.cos(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'ring': {
        const width = i.thick(c) * 0.5;
        ctx.lineWidth = width;
        circle(ctx, 0.5 - width / 2);
        ctx.stroke();
        break;
      }
      case 'sprite': {
        const source = texture(i.image);
        if (source) {
          const w = source.width,
            h = source.height,
            d = Math.max(w, h);
          ctx.drawImage(source, -w / (2 * d), -h / (2 * d), w / d, h / d);
        }
        break;
      }
      case 'stack':
        draw(i.a);
        draw(i.b);
        break;
      case 'switch_shape':
        draw(i.select(c) < 0.5 ? i.a : i.b);
        break;
      case 'transform': {
        const k = i.scale(c);
        ctx.translate(i.x(c), i.y(c));
        ctx.rotate(i.angle(c) * rad);
        ctx.scale(k, k);
        ctx.globalAlpha *= i.alpha(c);
        draw(i.instance);
        break;
      }
    }
  } finally {
    ctx.restore();
  }
}
function paintParticles(ctx, particles, inputs, t, texture, ratio) {
  let parts = 0;
  for (const p of particles) {
    const c = { t, p },
      style = p.style,
      shape = style?.instance ?? inputs?.instance;
    const diameter = (style?.size ?? inputs?.size)?.(c) ?? 7;
    const a = (style?.angle ?? inputs?.angle)?.(c) ?? 0;
    const fade = inputs?.fade(c) ?? 0.3;
    const opacity =
      (style?.alpha?.(c) ?? 1) *
      (inputs?.opacity(c) ?? 1) *
      (fade > 0 ? Math.min(1, Math.max(0, (p.life - t + p.birth) / (fade * p.life))) : 1);
    parts += shape?.cost ?? 1;
    assert(parts <= 90000, '预览实例部件过多，请简化外观或降低发射率');
    if (opacity <= 0) continue;
    ctx.save();
    try {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.translate(p.x + 480, p.y + 270);
      ctx.rotate(a * rad);
      ctx.scale(diameter, diameter);
      ctx.globalAlpha = opacity;
      drawInstance(ctx, shape, c, texture);
    } finally {
      ctx.restore();
    }
  }
}
export async function importBitmap(file) {
  assert(
    file &&
      ['image/png', 'image/jpeg', 'image/webp'].includes(file.type) &&
      file.size <= 12_000_000,
    '请选择 12 MB 以内的 PNG、JPEG 或 WebP',
  );
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 512 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    image.close();
  }
}

export function renderer(canvas, refresh) {
  const pool = [],
    assets = new Map();
  let scene, sim;
  function set(graph, preview) {
    scene = compileGraph(graph, preview);
    sim = simulation();
    for (const key of assets.keys()) if (!scene.images.has(key)) assets.delete(key);
    for (const src of scene.images) {
      if (assets.has(src)) continue;
      const img = new Image();
      img.onload = img.onerror = () => refresh?.();
      img.src = src;
      assets.set(src, img);
    }
  }
  function frame(step, scale = 1, thumbnail = null) {
    const ratio = 1 / scale,
      w = Math.round(960 * ratio),
      h = Math.round(540 * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      pool.length = 0;
    }
    // Use consistent 2D contexts for the first frame and after PNG readback.
    const main = canvas.getContext('2d', { willReadFrequently: true }),
      memo = new Map(),
      t = step / fps;
    let used = 0,
      total = 0,
      message = '',
      detail = '';
    main.clearRect(0, 0, w, h);
    function surface() {
      assert(used < 32, '单帧需超过 32 张中间图，超出预览上限');
      const off = pool[used++] ?? document.createElement('canvas');
      if (!pool[used - 1]) {
        off.width = w;
        off.height = h;
        pool[used - 1] = off;
      }
      const ctx = off.getContext('2d', { willReadFrequently: true });
      ctx.reset();
      return ctx;
    }
    function paint(ctx, i) {
      const particles = sim.sample(i.particles, step);
      total += particles.length;
      assert(total <= maxParticles, '预览合计超过 ' + maxParticles + ' 颗粒子');
      paintParticles(ctx, particles, i, t, texture, ratio);
    }
    function texture(source) {
      if (!source) return null;
      if (memo.has(source)) return memo.get(source);
      const { kind, i, src } = source;
      if (kind === 'bitmap') {
        const img = assets.get(src);
        if (!img) {
          message = '在「载入图片」节点选择一张图片';
          return null;
        }
        if (!img.complete) {
          message = '正在读取图片';
          return null;
        }
        assert(
          img.naturalWidth > 0 &&
            img.naturalHeight > 0 &&
            Math.max(img.naturalWidth, img.naturalHeight) <= 512,
          '贴图损坏或超过 512 像素',
        );
        return img;
      }
      const ctx = surface(),
        draw = (img) => {
          if (img) ctx.drawImage(img, 0, 0, w, h);
        };
      if (kind === 'render') {
        if (!i.particles) message = '将发射源连接到粒子渲染';
        paint(ctx, i);
      }
      if (kind === 'over') {
        draw(texture(i.a));
        draw(texture(i.b));
      }
      if (kind === 'glow') {
        const img = texture(i.image),
          gain = i.gain({ t }),
          radius = i.radius({ t });
        draw(img);
        ctx.globalCompositeOperation = 'lighter';
        ctx.filter = 'blur(' + radius * ratio + 'px)';
        for (let r = gain; r > 0; r -= 1) {
          ctx.globalAlpha = Math.min(1, r);
          draw(img);
        }
      }
      memo.set(source, ctx.canvas);
      return ctx.canvas;
    }
    const selected = scene.selected;
    if (!selected || selected.type === 'image') {
      const source = selected ? selected.v : scene.image,
        img = texture(source);
      if (img) {
        const k = Math.min(w / img.width, h / img.height);
        main.drawImage(
          img,
          (w - img.width * k) / 2,
          (h - img.height * k) / 2,
          img.width * k,
          img.height * k,
        );
      } else message ||= '连接图像以查看输出';
    } else if (!selected.v) message = '这个端口尚未接线';
    else if (selected.type === 'particles') {
      const particles = sim.sample(selected.v, step);
      total = particles.length;
      paintParticles(main, particles, null, t, texture, ratio);
    } else {
      const c = { p: { ...previewParticle, birth: t * 0.5, life: 6 }, t };
      if (selected.type === 'instance') {
        main.save();
        try {
          main.translate(w / 2, h / 2);
          main.scale(h * 0.58, h * 0.58);
          drawInstance(main, selected.v, c, texture);
        } finally {
          main.restore();
        }
        detail = '实例预览';
      } else if (selected.type === 'color') {
        main.fillStyle = css(selected.v(c) ?? white);
        main.fillRect(0, 0, w, h);
        detail = '颜色预览';
      } else
        message =
          typeLabels[selected.type] +
          '  ' +
          Number(selected.v(c).toFixed(4)) +
          (selected.v.per ? '  ·  样本粒子 5' : '');
    }
    if (thumbnail) {
      const ctx = thumbnail.getContext('2d'),
        tw = thumbnail.width,
        th = thumbnail.height;
      ctx.clearRect(0, 0, tw, th);
      const oldMessage = message,
        oldCount = total;
      try {
        // Inspecting a port must not replace the final-output thumbnail.
        total = 0;
        const final = selected ? texture(scene.image) : canvas;
        if (final) {
          const k = Math.min(tw / final.width, th / final.height);
          ctx.drawImage(
            final,
            (tw - final.width * k) / 2,
            (th - final.height * k) / 2,
            final.width * k,
            final.height * k,
          );
        }
      } catch {
        /* A valid upstream port can still be inspected when the sink is incomplete. */
      }
      message = oldMessage;
      total = oldCount;
    }
    return { total, detail, message };
  }
  return { set, frame };
}
