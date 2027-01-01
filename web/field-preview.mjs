// Keep geometry independent of the pixels used to sample a scalar output.
// The same 50 logical centres and transfer functions are used in local_fields.py.
export function instances(rgba, width, height) {
  return Array.from({ length: 50 }, (_, id) => {
    const x = 48.5 + (id % 10) * 96;
    const y = 54.5 + Math.floor(id / 10) * 108;
    const pixel = Math.floor(y * height / 540) * width + Math.floor(x * width / 960);
    const w = rgba[4 * pixel] / 255;
    return {
      id, x, y, weight: w, scale: 1 + 0.46 * w, angle: 32 * w, opacity: 1 - 0.7 * w,
      color: [0.15 + 0.85 * w, 0.78 - 0.65 * w, 0.94 - 0.52 * w],
    };
  });
}

export function objectPreview() {
  const samples = document.createElement('canvas');
  const read = samples.getContext('2d', { willReadFrequently: true });
  return (source, dest) => {
    const { width, height } = source;
    if (samples.width !== width || samples.height !== height) {
      samples.width = dest.width = width;
      samples.height = dest.height = height;
    }
    read.drawImage(source, 0, 0);
    const data = read.getImageData(0, 0, width, height).data;
    // Keep the same raster backend across screenshots, edits and undo.
    const ctx = dest.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(width / 960, 0, 0, height / 540, 0, 0);
    ctx.fillStyle = '#060b1b';
    ctx.fillRect(0, 0, 960, 540);
    for (const item of instances(data, width, height)) {
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.rotate(item.angle * Math.PI / 180);
      ctx.scale(item.scale, item.scale);
      ctx.globalAlpha = item.opacity;
      ctx.fillStyle = `rgb(${item.color.map((v) => Math.round(255 * v)).join(',')})`;
      ctx.fillRect(-27, -9, 54, 18);
      ctx.restore();
    }
  };
}
