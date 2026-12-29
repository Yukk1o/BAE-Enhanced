import { visible, title } from './graph.mjs';
const icons = {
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
export const hex = (v) =>
  '#' +
  v
    .slice(0, 3)
    .map((c) =>
      Math.round(Math.min(1, Math.max(c, 0)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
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

export function board(editor, select, notify, add, draft, pin) {
  const root = $('board'),
    world = $('world'),
    nodes = $('nodes'),
    svg = $('wires');
  let x = 0,
    y = 0,
    z = 1,
    drag,
    pending,
    autoFit = true;
  const positions = new Map(),
    ends = new Map();
  const loc = (id, p, d) => [id, p, d].join(':');
  function update() {
    world.style.transform = `translate(${x}px,${y}px) scale(${z})`;
    root.style.backgroundPosition = `${x}px ${y}px`;
    const dot = 24 * z * 2 ** Math.max(0, Math.ceil(Math.log2(0.65 / z)));
    root.style.backgroundSize = `${dot}px ${dot}px`;
    $('scale').textContent = Math.round(z * 100) + '%';
  }
  function fit() {
    autoFit = true;
    if (!positions.size) return;
    const all = [...positions.values()];
    const left = Math.min(...all.map((n) => n.offsetLeft)),
      top = Math.min(...all.map((n) => n.offsetTop)),
      right = Math.max(...all.map((n) => n.offsetLeft + n.offsetWidth)),
      bottom = Math.max(...all.map((n) => n.offsetTop + n.offsetHeight));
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
    const next = Math.min(2.5, Math.max(0.08, value));
    x = cx - ((cx - x) * next) / z;
    y = cy - ((cy - y) * next) / z;
    z = next;
    update();
  }
  function point(btn) {
    const box = btn.getBoundingClientRect(),
      base = world.getBoundingClientRect();
    return [
      ((btn.classList.contains('in') ? box.left : box.right) - base.left) / z +
        (btn.classList.contains('in') ? 6 : -6),
      (box.top + box.height / 2 - base.top) / z,
    ];
  }
  function wires() {
    svg.replaceChildren();
    for (const { from, to } of editor.current.graph.connections) {
      const a = ends.get(loc(from.node, from.port, 'out')),
        b = ends.get(loc(to.node, to.port, 'in'));
      if (!a || !b) continue;
      a.classList.add('linked');
      b.classList.add('linked');
      const [x1, y1] = point(a),
        [x2, y2] = point(b),
        d = Math.max(36, Math.abs(x2 - x1) * 0.48);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      line.setAttribute('d', `M${x1} ${y1} C${x1 + d} ${y1},${x2 - d} ${y2},${x2} ${y2}`);
      line.setAttribute('stroke', a.style.getPropertyValue('--tone'));
      svg.append(line);
    }
  }
  function clear() {
    pending?.btn.classList.remove('active');
    pending = null;
  }
  function port(id, def, dir, custom) {
    if (!def) return el('span');
    const [key, type] = def,
      btn = el('button', 'port ' + dir);
    btn.append(typeMark(type), el('span', '', custom ? key : names[key] || key.toUpperCase()));
    btn.dataset.type = type;
    btn.style.setProperty('--tone', tone[type]);
    btn.title = `${id}.${key} · ${type} · ${dir === 'out' ? '右键预览，再次右键返回最终输出' : '右键断开'}`;
    btn.dataset.port = key;
    ends.set(loc(id, key, dir), btn);
    const end = { node: id, port: key };
    btn.onclick = (e) => {
      e.stopPropagation();
      if (pending?.btn === btn) {
        clear();
        return;
      }
      if (pending && pending.dir !== dir) {
        const args = dir === 'in' ? { from: pending.end, to: end } : { from: end, to: pending.end };
        clear();
        try {
          editor.apply('node_connect', args);
        } catch (err) {
          notify(err.message);
        }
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
  function inlineControl(id, p) {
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
    } else if (p.type === 'color') {
      input.type = 'color';
      input.value = hex(p.default);
      read = () => [
        ...input.value
          .slice(1)
          .match(/../g)
          .map((x) => parseInt(x, 16) / 255),
        p.default[3],
      ];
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
        else input.value = p.type === 'color' ? hex(p.default) : p.default;
      }
    };
    return input;
  }
  function highlight(id) {
    for (const [key, n] of positions) n.classList.toggle('selected', key === id);
  }
  function render(selected, reset) {
    clear();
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
      box.style.left = n.position[0] + 'px';
      box.style.top = n.position[1] + 'px';
      box.style.setProperty('--tone', tone[outputs[0]?.[1] || 'color']);
      head.innerHTML = icon(
        {
          wgsl: 'wgsl',
          camera: 'camera',
          project_point: 'project_point',
          gradient: 'gradient',
          time: 'time',
          color: 'color',
          color_output: 'monitor',
          math: 'math',
          color_math: 'mix',
        }[k] || 'grid',
      );
      head.append(
        document.createTextNode(op.outputs?.length ? 'WGSL' : title(op)),
        el('div', 'spacer'),
        el(
          'small',
          '',
          op.outputs?.length
            ? `${inputs.length} → ${outputs.length}`
            : { float: 'F', color: 'RGBA', vec2: 'XY', vec3: 'XYZ', image: 'IMG' }[
                outputs[0]?.[1]
              ] || '',
        ),
      );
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
        row.append(port(n.id, def, 'in', true), inlineControl(n.id, p));
        box.append(row);
      }
      if (k === 'gradient') {
        const { a, b, falloff } = n.input_defaults,
          mode = el('div', 'mode', { linear: '线性', radial: '径向', conic: '角向' }[op.mode]);
        mode.append(el('span', '', `衰减 ${falloff.value.toFixed(2)}`));
        box.append(mode);
        const strip = el('div', 'strip');
        strip.style.background = `linear-gradient(to right,${hex(a.value)},${hex(b.value)})`;
        box.append(strip);
      }
      if (k === 'color') {
        const strip = el('div', 'strip');
        strip.style.background = hex(op.value);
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
    highlight(selected);
    if (reset) fit();
    wires();
  }
  root.onpointerdown = (e) => {
    if (e.target.closest('button, input, select') || e.button === 2) return;
    clear();
    const box = e.target.closest('.node');
    const id = box?.dataset.id;
    if (id) select(id);
    root.setPointerCapture(e.pointerId);
    drag = {
      id,
      box,
      client: [e.clientX, e.clientY],
      start: box ? [box.offsetLeft, box.offsetTop] : [x, y],
    };
  };
  root.onpointermove = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.client[0],
      dy = e.clientY - drag.client[1];
    if (Math.abs(dx) + Math.abs(dy) < 3) return;
    autoFit = false;
    if (drag.box) {
      drag.pos = [Math.round(drag.start[0] + dx / z), Math.round(drag.start[1] + dy / z)];
      drag.box.style.left = drag.pos[0] + 'px';
      drag.box.style.top = drag.pos[1] + 'px';
      wires();
    } else {
      x = drag.start[0] + dx;
      y = drag.start[1] + dy;
      update();
    }
  };
  root.onpointerup = root.onpointercancel = () => {
    const last = drag;
    drag = null;
    if (last?.pos) editor.apply('node_move', { id: last.id, position: last.pos });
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
    add([(e.clientX - r.left - x) / z, (e.clientY - r.top - y) / z]);
  };
  $('minus').onclick = () => zoom(z / 1.2);
  $('plus').onclick = () => zoom(z * 1.2);
  $('scale').onclick = () => zoom(1);
  $('fit').onclick = fit;
  new ResizeObserver(() => {
    if (autoFit) fit();
    wires();
  }).observe(root);
  return {
    render,
    fit,
    highlight,
    clear,
    reveal(id) {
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
