import { visible, title } from './graph.mjs';
import { columns, gestures } from './canvas.mjs';
import { wgslValueError } from './fields.mjs';
import { canConvert, channelSelect, family } from './node-actions.mjs';
import { colorButton } from './node-color.mjs';
import { describe, conflict } from './port-hints.mjs';
export { hex } from './node-color.mjs';
const icons = {
  copy: 'M9 9h11v12H9zM5 16H3V3h12v3',
  paste: 'M8 5H5v16h14V5h-3M9 3h6v4H9z',
  search: 'M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  graph: 'M3 6h5v5H3zM3 15h5v5H3zM16 10h5v5h-5zM8 8h2q2 0 2 2v5q0 2-2 2H8m4-5h4',
  marquee: 'M7 4H4v3m7-3h2m4 0h3v3m0 4v2m0 4v3h-3m-4 0h-2m-4 0H4v-3m0-4v-2',
  arrange: 'M3 4h6v6H3zM3 14h6v6H3zM16 9h5v6h-5zM9 7h3v10H9m3-5h4',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 5 2c-1.5 1-2 1.5-2 3m0 3v.2',
  swap: 'M4 8h16l-5-4M20 16H4l5 4',
  float: 'M10 4 6 20M18 4l-4 16M4 9h17M3 15h17',
  vec2: 'M5 19 19 5M8 5h11v11',
  vec3: 'M4 18 17 5M8 5h9v9M7 21 20 8',
  mat4: 'M7 3H3v18h4M17 3h4v18h-4M8 8h1m6 0h1m-8 8h1m6 0h1',
  camera: 'M3 6h12v12H3zM15 10l6-4v12l-6-4',
  project_point: 'M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  image: 'M4 4h16v16H4zM5 17l6-6 4 4 2-2 3 3',

  wgsl: 'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  open: 'M3 18V5h6l2 2h10v3M3 19l3-8h16l-3 8z',
  save: 'M4 3h13l3 3v15H4zM8 3v7h8V3M8 20v-6h8v6',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M6 18 18 6',
  down: 'M6 9l6 6 6-6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  fit: 'M3 9V4h6m6 0h6v5M3 15v5h6m6 0h6v-5',
  undo: 'M9 4 3 10l6 6M3 10h11a6 6 0 0 1 6 6v3',
  redo: 'M15 4l6 6-6 6m6-6H10a6 6 0 0 0-6 6v3',
  trash: 'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7m4-7v7',
  monitor: 'M2 4h20v13H2zM12 17v3M8 21h8',
  tune: 'M3 7h5m5 0h8M3 17h9m5 0h4M8 5h5v4H8zM12 15h5v4h-5z',
  play: 'M6 4v16l14-8z',
  pause: 'M8 4v16m8-16v16',
  grid: 'M3 3h18v18H3zM12 3v18M3 12h18',
  gradient: 'M3 4h18v16H3zM6 4v16M9 4v16m4-16v16',
  mix: 'M12 7a7 7 0 1 0 0 10 7 7 0 1 0 0-10M12 7q-6 5 0 10 6-5 0-10',
  time: 'M12 3a9 9 0 1 0 .01 0M12 7v5l4 2',
  math: 'M2 13q5-16 10 0t10 0',
  color: 'M12 3Q6 10 6 15a6 6 0 0 0 12 0q0-5-6-12',
};
export function nodeIcon(kind) {
  const alternate = {
    position: 'project_point',
    resolution: 'monitor',
    frame_index: 'time',
    sample_image: 'image',
    color_output: 'monitor',
    color_math: 'mix',
    combine_color: 'color',
    split_color: 'color',
    uv_mapping: 'vec2',
    combine_vec2: 'vec2',
    split_vec2: 'vec2',
    combine_vec3: 'vec3',
    split_vec3: 'vec3',
    splat: 'vec2',
  };
  return icon(alternate[kind] || kind);
}
export const $ = (id) => document.getElementById(id);
export function el(tag, cls = '', text = '') {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}
export function icon(name) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name] || icons.grid}"/></svg>`;
}
const tone = {
  color: '#6cd6b0',
  float: '#7fb9ff',
  vec2: '#c0a0f9',
  vec3: '#dfa3fb',
  mat4: '#edb57f',
  image: '#79cee4',
};
export function typeMark(type) {
  const mark = el('span', 'type-mark');
  mark.style.color = tone[type];
  mark.innerHTML = icon(type);
  mark.title = type;
  return mark;
}
const names = {
  value: '值',
  coordinate: '坐标',
  position: '位置',
  forward: '前向',
  right: '右向',
  up: '上向',
  zoom: '缩放（像素）',
  focal_mm: '等效焦距（mm）',
  resolution: '合成尺寸',
  active: '有活动摄影机',
  view: '视图矩阵',
  projection: '投影矩阵',
  view_projection: '视图投影矩阵',
  matrix: '矩阵',
  point: '世界坐标',
  visible: '画面内',
  color: '颜色',
  image: '图像',
  translation: '平移',
  rotation: '旋转',
  scale: '缩放',
  pivot: '中心',
  factor: '系数',
  min: '最小值',
  max: '最大值',
};
// Leave the entire column below a toolbar insertion clear. The new card's
// height depends on its controls and code, and is unknown until it is drawn.
export function insertionPoint([cx, cy], boxes) {
  const width = boxes[0]?.width ?? 180;
  const left = Math.round(cx - width / 2);
  const top = Math.round(cy - 30);
  const columns = new Set(boxes.map((b) => b.left));
  if (![...columns].some((x) => Math.abs(x - left) < 34)) columns.add(left);
  let best,
    distance = Infinity;
  for (const x of columns) {
    let y = top;
    for (const b of boxes) {
      if (x < b.left + b.width + 16 && x + width + 16 > b.left) y = Math.max(y, b.bottom + 34);
    }
    const score = (x - left) ** 2 + (y - top) ** 2;
    if (score < distance) {
      best = [x, y];
      distance = score;
    }
  }
  return best;
}

export function gradientMode(current, onChange) {
  const modes = el('div', 'gradient-mode');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', '渐变模式');
  for (const [mode, name] of Object.entries({ linear: '线性', radial: '径向', conic: '角向' })) {
    const b = el('button', '', name);
    b.setAttribute('aria-pressed', String(mode === current));
    b.onclick = () => {
      if (mode !== current) onChange(mode);
    };
    modes.append(b);
  }
  return modes;
}

export function board(editor, select, notify, add, draft, pin, scope) {
  const root = $('board'),
    world = $('world'),
    nodes = $('nodes'),
    svg = $('wires');
  let x = 0,
    y = 0,
    z = 1,
    pending,
    autoFit = true;
  const positions = new Map(),
    ends = new Map();
  const hints = new WeakMap();
  const loc = (id, p, d) => [id, p, d].join(':');
  function positionNumber(field = document.activeElement?.closest('.card-number')) {
    if (!field || !nodes.contains(field)) return;
    const board = root.getBoundingClientRect();
    const slot = field.getBoundingClientRect();
    const left = (board.left + 2 - slot.left) / z;
    const right = (board.right - 2 - slot.left) / z;
    field.style.setProperty('--card-number-left', `${left}px`);
    field.style.setProperty('--card-number-right', `${right}px`);
    field.style.setProperty('--card-number-room', `${Math.max(0, right - left)}px`);
  }
  function update() {
    world.style.transform = `translate(${x}px,${y}px) scale(${z})`;
    root.style.backgroundPosition = `${x}px ${y}px`;
    const dot = 24 * z * 2 ** Math.max(0, Math.ceil(Math.log2(0.65 / z)));
    root.style.backgroundSize = `${dot}px ${dot}px`;
    $('scale').textContent = Math.round(z * 100) + '%';
    positionNumber();
  }
  function fit() {
    autoFit = true;
    if (!positions.size) {
      x = y = 0;
      z = 1;
      update();
      return;
    }
    const { left, top, right, bottom } = bounds();
    const margin = root.clientWidth > 600 ? 68 : 24;
    z = Math.max(
      0.02,
      Math.min(
        1.18,
        (root.clientWidth - margin) / (right - left),
        (root.clientHeight - margin) / (bottom - top),
      ),
    );
    x = (root.clientWidth - (right + left) * z) / 2;
    y = (root.clientHeight - (bottom + top) * z) / 2;
    update();
  }
  function zoom(value, cx = root.clientWidth / 2, cy = root.clientHeight / 2) {
    autoFit = false;
    const next = Math.min(2.5, Math.max(0.02, value));
    x = cx - ((cx - x) * next) / z;
    y = cy - ((cy - y) * next) / z;
    z = next;
    update();
  }
  function point(btn) {
    const closed = btn.closest('.collapsed');
    if (closed)
      return [
        closed.offsetLeft + (btn.classList.contains('in') ? 0 : closed.offsetWidth),
        closed.offsetTop + closed.offsetHeight / 2,
      ];
    const box = btn.getBoundingClientRect(),
      base = world.getBoundingClientRect();
    return [
      ((btn.classList.contains('in') ? box.left : box.right) - base.left) / z +
        (btn.classList.contains('in') ? 6 : -6),
      (box.top + box.height / 2 - base.top) / z,
    ];
  }
  function curve([x1, y1], [x2, y2], color) {
    const d = Math.max(36, Math.abs(x2 - x1) * 0.48);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    line.setAttribute('d', `M${x1} ${y1} C${x1 + d} ${y1},${x2 - d} ${y2},${x2} ${y2}`);
    line.setAttribute('stroke', color);
    svg.append(line);
    return line;
  }
  function wires() {
    svg.replaceChildren();
    for (const { from, to } of editor.current.graph.connections) {
      const a = ends.get(loc(from.node, from.port, 'out')),
        b = ends.get(loc(to.node, to.port, 'in'));
      if (!a || !b) continue;
      a.classList.add('linked');
      b.classList.add('linked');
      const warning = conflict(hints.get(a), hints.get(b));
      curve(point(a), point(b), warning ? '#efbd58' : a.style.getPropertyValue('--tone'));
      if (warning) {
        b.classList.add('usage-warning');
        b.title = `${b.dataset.tip}\n⚠ ${warning}`;
      }
    }
  }
  let cable;
  function clear() {
    cable?.cancel();
    pending?.btn.classList.remove('active');
    pending = null;
  }
  function connect(args) {
    clear();
    try {
      const source = ends.get(loc(args.from.node, args.from.port, 'out'));
      const target = ends.get(loc(args.to.node, args.to.port, 'in'));
      if (!source || !target) return;
      if (canConvert(source.dataset.type, target.dataset.type)) {
        const a = point(source), b = point(target);
        return add(placeNear([(a[0]+b[0])/2, (a[1]+b[1])/2]), target, args);
      }
      editor.apply('node_connect', args);
    } catch (e) {
      notify(e.message);
    }
  }
  function placeNear(point) {
    return insertionPoint(point, [...positions.values()].map(n => ({
      left:n.offsetLeft, width:n.offsetWidth, bottom:n.offsetTop + n.offsetHeight,
    })));
  }
  function dragPort(btn, dir, end, down) {
    if (!down.isPrimary || down.button !== 0) return;
    const revision = editor.status().revision;
    const moved = event => Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) >= 4;
    const signal = new AbortController();
    const listen = (event, fn) => btn.addEventListener(event, fn, { signal: signal.signal });
    btn.setPointerCapture(down.pointerId);
    let ghost, target;
    function cancel() {
      signal.abort();
      ghost?.remove();
      target?.classList.remove('port-target');
      if (ghost) btn.classList.remove('active');
      cable = null;
    }
    function endpoint(e) {
      const other = document.elementFromPoint(e.clientX, e.clientY)?.closest('.port');
      return other && nodes.contains(other) && !other.classList.contains(dir) ? other : null;
    }
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      btn.dataset.dragged = 'true';
      clear();
      if (btn.hasPointerCapture(down.pointerId)) btn.releasePointerCapture(down.pointerId);
    }, {capture:true, signal:signal.signal});
    listen('pointermove', (e) => {
      if (down.pointerId !== e.pointerId) return;
      if (!ghost) {
        if (!moved(e)) return;
        pending?.btn.classList.remove('active');
        pending = null;
        btn.classList.add('active');
        btn.dataset.dragged = 'true';
      }
      target?.classList.remove('port-target');
      target = endpoint(e);
      if (target) {
        const [source, input] = dir === 'out' ? [btn, target] : [target, btn];
        if (source.dataset.type === input.dataset.type ||
            canConvert(source.dataset.type, input.dataset.type))
          target.classList.add('port-target');
      }
      const rect = world.getBoundingClientRect();
      const a = point(btn),
        b = target ? point(target) : [(e.clientX - rect.left) / z, (e.clientY - rect.top) / z];
      ghost?.remove();
      const color = btn.style.getPropertyValue('--tone');
      ghost = dir === 'out' ? curve(a, b, color) : curve(b, a, color);
      ghost.classList.add('loose');
    });
    listen('pointerup', (e) => {
      if (down.pointerId !== e.pointerId) return;
      // A quick release can cross the threshold before a move is painted.
      const dragged = !!ghost || moved(e);
      if (dragged) btn.dataset.dragged = 'true';
      const other = dragged && endpoint(e);
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      cancel();
      if (!dragged || revision !== editor.status().revision) return;
      clear();
      if (!other && hit && root.contains(hit) &&
          !hit.closest('.node, #selection-strip, button, input, select, textarea, [contenteditable]')) {
        const r = world.getBoundingClientRect();
        return add(placeNear([(e.clientX-r.left)/z,(e.clientY-r.top)/z]),
          {left:e.clientX,top:e.clientY,bottom:e.clientY,returnFocus:btn},
          dir === 'out' ? {from:end} : {to:end});
      }
      if (!other) return;
      const to = { node: other.closest('.node').dataset.id, port: other.dataset.port };
      connect(dir === 'out' ? { from: end, to } : { from: to, to: end });
    });
    listen('lostpointercapture', cancel);
    listen('pointercancel', cancel);
    cable = { cancel };
  }
  function port(id, def, dir, custom) {
    if (!def) return el('span');
    const [key, type] = def,
      btn = el('button', 'port ' + dir);
    btn.append(typeMark(type), el('span', '', custom ? key : names[key] || key.toUpperCase()));
    btn.dataset.type = type;
    btn.style.setProperty('--tone', tone[type]);
    const op = editor.current.graph.nodes.find((n) => n.id === id).operation;
    const hint = describe(op, dir === 'out' ? 'outputs' : 'inputs', key, type);
    hints.set(btn, hint);
    const usage = hint.axes ? `${hint.text} · ` : '';
    const en = document.documentElement.lang.startsWith('en');
    const gesture = en ? 'Drag to empty space for compatible nodes' : '拖到空白处查看兼容节点';
    const rightClick = dir === 'out' ? (en ? 'Right-click to preview or reset' : '右键预览，再次右键返回最终输出')
      : (en ? 'Right-click to disconnect' : '右键断开');
    btn.dataset.tip = btn.title = `${id}.${key} · ${usage}${type} · ${gesture} · ${rightClick}`;
    btn.dataset.port = key;
    ends.set(loc(id, key, dir), btn);
    const end = { node: id, port: key };
    btn.onpointerdown = (e) => {
      delete btn.dataset.dragged;
      dragPort(btn, dir, end, e);
    };
    btn.onclick = (e) => {
      e.stopPropagation();
      if (e.detail && btn.dataset.dragged) return;
      if (pending?.btn === btn) {
        clear();
        return;
      }
      if (pending && pending.dir !== dir) {
        const args = dir === 'in' ? { from: pending.end, to: end } : { from: end, to: pending.end };
        connect(args);
        return;
      }
      clear();
      pending = { btn, end, dir };
      btn.classList.add('active');
    };
    btn.oncontextmenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (dir === 'in') editor.apply('node_disconnect', { to: end });
      else {
        clear();
        pin(id, key);
      }
    };
    return btn;
  }
  function cardNumber(id, port) {
    const { key } = port;
    const en = document.documentElement.lang.startsWith('en');
    const label = (en ? port.english_name || port.name : port.name || port.english_name) || key;
    const readout = el('span', 'card-number-value', String(port.default));
    readout.setAttribute('aria-hidden', 'true');
    let revision;
    const current = () => revision === editor.status().revision;
    const { element, input } = globalThis.BaeInspectorV1.number({
      value: port.default,
      label: `${label} · ${id}.${key}`,
      onPreview(value) {
        if (!current()) return;
        readout.textContent = input.value;
        draft({ id, key, value });
      },
      onCommit(value) {
        if (!current()) return false;
        try {
          editor.apply('node_set', { id, key, value });
        } catch (error) {
          notify(wgslValueError(port, error.message), error.message);
          return false;
        }
      },
      onCancel({ reason, value }) {
        readout.textContent = String(value);
        draft();
        if (reason === 'invalid') notify(wgslValueError(port));
      },
    });
    element.classList.add('inline-control', 'card-number');
    element.append(readout);
    input.title = `${label} · ${port.default}`;
    input.addEventListener('pointerdown', () => {
      if (document.activeElement !== input) revision = editor.status().revision;
    });
    input.addEventListener('focus', () => {
      revision = editor.status().revision;
      positionNumber(element);
    });
    return element;
  }
  function inlineControl(id, p) {
    if (p.type === 'color') {
      const chip = colorButton(editor, draft, id, p.key, p.name || p.key, p.default, { select });
      chip.classList.add('inline-control');
      return chip;
    }
    const input = el(p.control === 'popup' ? 'select' : 'input', 'inline-control');
    input.setAttribute('aria-label', `节点 ${id} · ${p.key}`);
    input.title = p.name || p.key;
    let read;
    if (p.control === 'popup') {
      p.choices.forEach((label, i) => input.add(new Option(label, i + 1)));
      input.value = p.default;
      read = () => Number(input.value);
    } else if (p.control === 'checkbox') {
      input.type = 'checkbox';
      input.checked = !!p.default;
      read = () => Number(input.checked);
    } else {
      input.type = 'number';
      input.step = 'any';
      input.value = p.default;
      read = () => input.valueAsNumber;
      input.onkeydown = (e) => {
        if (e.key === 'Enter') input.blur();
      };
    }
    input.oninput = () => {
      const value = read();
      if (!Number.isNaN(value)) draft({ id, key: p.key, value });
    };
    input.onchange = () => {
      select(id);
      try {
        const value = read();
        if (Number.isNaN(value)) throw Error('请输入有效数值');
        editor.apply('node_set', { id, key: p.key, value });
      } catch (e) {
        draft();
        notify(e.message);
        if (input.type === 'number') input.value = p.default;
        else if (input.type === 'checkbox') input.checked = !!p.default;
        else input.value = p.default;
      }
    };
    return input;
  }
  function gradientControls(box, { id, operation, input_defaults }) {
    const g = editor.current.graph;
    const control = (key, name) => {
      const { type, value } = input_defaults[key];
      const field = inlineControl(id, { key, type, default: value, name });
      field.disabled = g.connections.some(
        ({ to, from }) =>
          to.node === id &&
          to.port === key &&
          g.nodes.some((n) => n.id === from.node && n.operation.kind !== 'parameter'),
      );
      return field;
    };
    const colors = el('div', 'gradient-colors'),
      swap = el('button'),
      a = control('a', '起始颜色'),
      b = control('b', '结束颜色');
    swap.innerHTML = icon('swap');
    swap.title = '交换颜色';
    swap.setAttribute('aria-label', swap.title);
    swap.disabled = a.disabled || b.disabled;
    swap.onclick = () => editor.apply('swap_colors', { id });
    colors.append(a, swap, b);
    const falloff = el('label', 'falloff', '衰减');
    const amount = control('falloff', '衰减');
    amount.min = 0.001;
    amount.max = 1000;
    falloff.append(amount);
    const strip = el('div', 'strip color-chip');
    const show = () => {
      const ink = (chip) => chip.style.getPropertyValue('--ink');
      strip.style.setProperty('--ramp', `linear-gradient(to right,${ink(a)},${ink(b)})`);
    };
    a.addEventListener('input', show);
    b.addEventListener('input', show);
    show();
    box.append(
      gradientMode(operation.mode, (value) => editor.apply('node_set', { id, key: 'mode', value })),
      colors,
      falloff,
      strip,
    );
  }
  function highlight(ids = scope.ids) {
    for (const [key, n] of positions) n.classList.toggle('selected', ids.includes(key));
    const label = $('selected-count');
    label.hidden = ids.length < 2;
    label.textContent = '已选节点  ' + ids.length;
  }
  function render(selected, reset) {
    clear();
    cancelDrag();
    nodes.replaceChildren();
    positions.clear();
    ends.clear();
    for (const n of visible(editor.current.graph)) {
      const op = n.operation,
        k = op.kind,
        { inputs, outputs } = editor.ports(op),
        box = el('div', 'node'),
        head = el('header');
      box.dataset.id = n.id;
      box.classList.toggle('collapsed', !!n.collapsed);
      box.style.left = n.position[0] + 'px';
      box.style.top = n.position[1] + 'px';
      box.style.setProperty('--tone', tone[outputs[0]?.[1] || 'color']);
      head.innerHTML = nodeIcon(k);
      const caption = n.display_name || family(k)?.[document.documentElement.lang.startsWith('en') ? 'en' : 'zh']
        || (op.outputs?.length ? 'WGSL' : title(op));
      const fold = el('button', 'fold-node');
      fold.title = (n.collapsed ? '展开' : '折叠') + ' ' + caption;
      fold.setAttribute('aria-label', fold.title);
      fold.setAttribute('aria-expanded', String(!n.collapsed));
      fold.innerHTML = icon('down');
      fold.onclick = () => editor.apply('fold_node', { id: n.id });
      head.title = caption + ' · ' + n.id + (k === 'wgsl' ? ' · 双击编辑表达式' : '');
      head.append(el('span', 'caption', caption), fold);
      const channel = channelSelect(n, editor, notify);
      if (channel) fold.before(channel);
      box.append(head);
      // Keep the output sockets together above the editable input rows.
      const parameters = new Map((op.inputs ?? []).map((p) => [p.key, p]));
      const paired = [],
        fields = [];
      for (const def of inputs) {
        const p = parameters.get(def[0]);
        const editable =
          p?.default != null &&
          ['float', 'color'].includes(p.type) &&
          !editor.current.graph.connections.some((c) => c.to.node === n.id && c.to.port === p.key);
        if (editable) fields.push([def, p]);
        else paired.push(def);
      }
      for (let i = 0; i < Math.max(paired.length, outputs.length); i++) {
        const row = el('div', 'row');
        row.append(
          port(n.id, paired[i], 'in', op.outputs),
          port(n.id, outputs[i], 'out', op.outputs),
        );
        box.append(row);
      }
      for (const [def, p] of fields) {
        const row = el('div', 'row inline-row');
        const field = p.type === 'float' && !['checkbox', 'popup'].includes(p.control)
          ? cardNumber(n.id, p)
          : inlineControl(n.id, p);
        row.append(port(n.id, def, 'in', true), field);
        box.append(row);
      }
      if (k === 'gradient') gradientControls(box, n);
      if (k === 'color') {
        const strip = colorButton(editor, draft, n.id, 'value', '纯色', op.value, { select });
        strip.classList.add('strip');
        box.append(strip);
      }
      if (['vec2', 'vec3', 'float'].includes(k))
        box.append(
          el(
            'div',
            'readout',
            [op.value]
              .flat()
              .map((v) => Number(v.toPrecision(4)))
              .join('  '),
          ),
        );
      if (k === 'wgsl' && op.expression) box.append(el('div', 'code-preview', op.expression));
      if (k === 'color_output') {
        const c = el('canvas');
        c.width = 312;
        c.height = 176;
        c.id = 'mini';
        box.append(c);
      }
      nodes.append(box);
      positions.set(n.id, box);
    }
    highlight();
    if (reset) fit();
    wires();
  }
  const cancelDrag = gestures({
    root,
    boxes: positions,
    scope,
    select,
    highlight,
    clear,
    wires,
    zoom: () => z,
    magnify: zoom,
    multi: $('multi'),
    marquee: $('marquee'),
    move: (positions) => {
      autoFit = false;
      editor.apply('move_selection', { positions });
    },
    pan: (left, top) => {
      if (left === undefined) return [x, y];
      autoFit = false;
      x = left;
      y = top;
      update();
    },
  });
  $('arrange').onclick = () => {
    if (!positions.size) return;
    editor.apply('move_selection', {
      positions: columns(positions, editor.current.graph.connections),
    });
    fit();
  };
  root.onwheel = (e) => {
    if (e.target.closest('input,select')) return;
    e.preventDefault();
    const r = root.getBoundingClientRect();
    zoom(z * Math.exp(-e.deltaY * 0.0013), e.clientX - r.left, e.clientY - r.top);
  };
  root.oncontextmenu = (e) => {
    if (e.target.closest('input,select')) return;
    e.preventDefault();
    const r = root.getBoundingClientRect();
    add([(e.clientX - r.left - x) / z, (e.clientY - r.top - y) / z], {
      left: e.clientX,
      bottom: e.clientY,
    });
  };
  $('minus').onclick = () => zoom(z / 1.2);
  $('plus').onclick = () => zoom(z * 1.2);
  $('scale').onclick = () => zoom(1);
  $('fit').onclick = fit;
  new ResizeObserver(() => {
    if (autoFit) fit();
    else positionNumber();
    wires();
  }).observe(root);
  function bounds(ids = positions.keys()) {
    const all = [...ids].map((id) => positions.get(id));
    return {
      left: Math.min(...all.map((n) => n.offsetLeft)),
      right: Math.max(...all.map((n) => n.offsetLeft + n.offsetWidth)),
      top: Math.min(...all.map((n) => n.offsetTop)),
      bottom: Math.max(...all.map((n) => n.offsetTop + n.offsetHeight)),
    };
  }
  return {
    render,
    fit,
    editing: () => !!cable || cancelDrag.active(),
    bounds,
    pasteOffset(block) {
      let dy = block.bottom - block.top + 40;
      for (const n of [...positions.values()].sort((a, b) => a.offsetTop - b.offsetTop)) {
        if (
          n.offsetLeft + n.offsetWidth < block.left - 8 ||
          n.offsetLeft > block.right + 8 ||
          n.offsetTop + n.offsetHeight < block.top + dy - 8 ||
          n.offsetTop > block.bottom + dy + 8
        )
          continue;
        dy = n.offsetTop + n.offsetHeight + 40 - block.top;
      }
      return dy;
    },
    highlight,
    clear() {
      cancelDrag();
      clear();
      $('multi').setAttribute('aria-pressed', 'false');
    },
    reveal(id, output) {
      if (output) ends.get(loc(id, output, 'out'))?.focus({ preventScroll: true });
      const r = positions.get(id).getBoundingClientRect(),
        view = root.getBoundingClientRect();
      if (r.left < view.left || r.right > view.right || r.top < view.top || r.bottom > view.bottom)
        fit();
    },
    insertion: () =>
      insertionPoint(
        [(root.clientWidth / 2 - x) / z, (root.clientHeight / 2 - y) / z],
        [...positions.values()].map((n) => ({
          left: n.offsetLeft,
          width: n.offsetWidth,
          bottom: n.offsetTop + n.offsetHeight,
        })),
      ),
  };
}
