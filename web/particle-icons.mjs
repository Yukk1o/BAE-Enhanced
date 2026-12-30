export const symbols = {
  group: ['节点组', 'M3 4h7v6H3zM14 14h7v6h-7zM10 7h5q3 0 3 3v4M6 10v7h8'],
  star: ['星芒', 'M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z'],
  instance: ['实例', 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M8 5l9 5'],
  shape: ['几何', 'M12 3l9 16H3zM12 10a5.5 5.5 0 1 0 .01 0'],
  ring: ['圆形', 'M12 3a9 9 0 1 0 .01 0M12 8a4 4 0 1 0 .01 0'],
  emit: [
    '发射',
    'M3 20h6M6 16l1-3m3 4 3-3M12 6a2 2 0 1 0 .01 0M19 10a1.5 1.5 0 1 0 .01 0M4 4v.1M21 3h.1M18 18v.1',
  ],
  motion: ['运动', 'M2 17c6 0 6-12 13-12h6m-4-3 4 3-4 4M4 21c7-1 7-9 15-9'],
  color: ['调色', 'M12 2C9 6 5 10 5 15a7 7 0 0 0 14 0c0-5-4-9-7-13M8 15q0 3 3 3'],
  image: ['图像', 'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 7a1.5 1.5 0 1 0 .01 0'],
  texture: ['纹理', 'M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18M3 3l6 6 6 6 6 6'],
  clock: ['时间', 'M12 3a9 9 0 1 0 .01 0M12 7v5l4 2'],
  math: ['数值', 'M3 6h7M6.5 2.5v7M14 6h7M4 14l5 5M4 19l5-5M14 15h7M14 19h7'],
  glow: [
    '辉光',
    'M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M12 8a4 4 0 1 0 .01 0',
  ],
  effect: ['效果', 'M4 6h8m5 0h3M4 12h3m5 0h8M4 18h8m5 0h3M12 4h5v4h-5zM7 10h5v4H7zM12 16h5v4h-5z'],
  output: ['输出', 'M3 4h18v13H3zM8 21h8M12 17v4'],
  choice: ['切换', 'M3 5h5l8 14h5M3 19h5L16 5h5M18 2l3 3-3 3M18 16l3 3-3 3'],
};
const keys = {
  source: 'emit',
  launch: 'motion',
  force: 'motion',
  drag: 'motion',
  vortex: 'motion',
  scatter: 'motion',
  combine: 'group',
  style: 'effect',
  render: 'image',
  disk: 'ring',
  ring: 'ring',
  star: 'star',
  sprite: 'texture',
  bitmap: 'image',
  stack: 'instance',
  transform: 'shape',
  switch_shape: 'choice',
  clock: 'clock',
  swatch: 'color',
  blend: 'color',
  glow: 'glow',
  over: 'image',
  display: 'output',
  inlet: 'group',
  outlet: 'group',
};
export function symbol(key) {
  const [, path] = Object.hasOwn(symbols, key) ? symbols[key] : symbols.group;
  return (
    '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    path +
    '"/></svg>'
  );
}
export const operationIcon = (op) =>
  symbol(op.kind === 'bundle' ? op.icon : (keys[op.kind] ?? 'math'));
