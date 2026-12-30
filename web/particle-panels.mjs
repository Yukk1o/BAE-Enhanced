import { $, el, hex, icon } from './board.mjs';
import { button, dialog } from './panels.mjs';
import { fill } from './fields.mjs';
import { symbol, symbols, operationIcon } from './particle-icons.mjs';
import {
  alias,
  assert,
  describe,
  fieldType,
  find,
  internal,
  numeric,
  typeLabels,
  units,
  value,
  wireKey,
} from './particle-graph.mjs';
import { portSpec, typeId } from './particle-bundle.mjs';

function control(name, initial = '', type = 'text') {
  const node = el('input');
  node.type = type;
  node.setAttribute('aria-label', name);
  if (type === 'checkbox') node.checked = !!initial;
  else node.value = initial;
  if (type === 'text') node.maxLength = 80;
  return node;
}
function label(name, ...items) {
  const l = el('label', 'p-row');
  l.append(el('span', '', name), ...items);
  return l;
}
function dropdown(label, entries, current) {
  const list = el('select');
  list.setAttribute('aria-label', label);
  for (const key of entries) list.add(new Option(typeLabels[key], key, false, current === key));
  return list;
}
function primary(name, fn) {
  const b = button(name, fn);
  b.className = 'primary';
  return b;
}
function line(text, ...items) {
  const box = el('div', 'p-line');
  if (text) box.append(el('span', '', text));
  box.append(...items);
  return box;
}
export function close() {
  $('info').close();
}
export function editDialog(plan, original, submit) {
  const editing = !!original;
  const box = dialog(editing ? '编辑节点接口' : '封装为节点');
  const form = el('div', 'p-editor');
  const error = el('div', 'p-error');
  error.setAttribute('role', 'alert');
  box.append(form);
  const title = control('节点名称', original?.name ?? '');
  title.placeholder = '例如  星芒';
  const nameRow = label('节点名称', title);
  let selected = original?.icon ?? 'group';
  const grid = el('div', 'p-icons');
  function mark() {
    for (const b of grid.children)
      b.setAttribute('aria-pressed', String(b.dataset.key === selected));
  }
  for (const [key, [name]] of Object.entries(symbols)) {
    const b = button('', () => {
      selected = key;
      mark();
    });
    b.innerHTML = symbol(key);
    b.title = name;
    b.dataset.key = key;
    b.setAttribute('aria-label', name + '图标');
    grid.append(b);
  }
  mark();
  form.append(nameRow, el('div', 'p-subhead', '节点图标'), grid);
  const sections = el('div', 'p-ports');
  const sides = [
    ['inputs', '输入'],
    ['outputs', '输出'],
  ];
  for (const [side, name] of sides) {
    const input = side === 'inputs',
      list = plan[side],
      section = el('section', 'p-side'),
      items = el('div', 'p-items');
    const add = button('＋ 添加' + name, () => {
      let j = 1;
      while (
        list.some((s) => s.pin.key === 'port' + j) ||
        original?.[side].some((p) => p.key === 'port' + j)
      )
        j++;
      list.push({
        pin: portSpec('自定义' + name + j, 'float', 'port' + j, input),
        enabled: true,
        custom: true,
      });
      draw();
      items.lastElementChild?.querySelector('input[type=text]')?.select();
    });
    const head = line(name, add);
    head.classList.add('p-side-title');
    section.append(head, items);
    sections.append(section);
    function draw() {
      items.replaceChildren();
      if (!list.length) items.append(el('div', 'subtle', '还没有' + name + '端口'));
      for (const [j, s] of list.entries()) {
        const row = el('div', 'p-pin'),
          p = s.pin;
        const prefix = (s.source ? s.source + ' · ' : '') + (s.label ?? p.name);
        const check = control('公开' + name + ' ' + prefix, s.enabled, 'checkbox');
        check.disabled = !!s.required;
        const text = control(name + '名称 ' + prefix, p.name);
        const pinType = dropdown(
          name + '类型 ' + p.name,
          s.custom ? Object.keys(typeLabels) : [p.type],
          p.type,
        );
        pinType.disabled = !s.custom;
        pinType.title = typeLabels[p.type] + (s.custom ? '' : ' · 继承自端口');
        pinType.onchange = () => {
          s.pin = portSpec(p.name, pinType.value, p.key, input);
          draw();
        };
        text.oninput = () => (p.name = text.value);
        const details = el(
          'small',
          '',
          s.custom ? '进入子图后连线' : prefix + (s.required ? ' · 已连线' : ''),
        );
        const center = el('div', 'p-pin-main');
        center.append(text, details);
        check.onchange = () => {
          s.enabled = check.checked;
          update();
        };
        function update() {
          text.disabled = !s.enabled;
          row.classList.toggle('off', !s.enabled);
          if (s.custom) pinType.disabled = !s.enabled;
        }
        update();
        const order = el('div', 'p-order');
        for (const [d, caption] of [
          [-1, '上移'],
          [1, '下移'],
        ]) {
          const b = button(d === -1 ? '⌃' : '⌄', () => {
            list.splice(j, 1);
            list.splice(j + d, 0, s);
            draw();
          });
          b.setAttribute('aria-label', caption + ' ' + prefix);
          b.disabled = j + d < 0 || j + d >= list.length;
          order.append(b);
        }
        row.append(check, center, pinType, order);
        items.append(row);
      }
    }
    draw();
  }
  form.append(sections);
  const register = control('注册效果类型', !!original?.typeId, 'checkbox');
  const registration = el('div', 'p-reg');
  const components = original?.typeId?.split(':') ?? [];
  const plugin = control('插件 ID', components[0] ?? ''),
    type = control('类型名', components[1] ?? ''),
    preview = el('code');
  plugin.placeholder = 'demo.spark';
  type.placeholder = '星芒';
  function showKey() {
    registration.hidden = !register.checked;
    preview.textContent = (plugin.value.trim() || '插件ID') + ':' + (type.value.trim() || '类型名');
  }
  register.onchange = plugin.oninput = type.oninput = showKey;
  registration.append(plugin, type, preview);
  const toggle = el('label', 'p-register');
  toggle.append(register, '注册效果类型', el('small', 'subtle', '仅在本地登记'));
  const save = control('同时存入我的节点', !editing, 'checkbox'),
    store = el('label', 'p-register');
  store.append(save, '同时存入我的节点');
  form.append(toggle, registration);
  showKey();
  const done = primary(editing ? '应用修改' : '完成封装', () => {
    try {
      assert(title.value.trim(), '请输入节点名称');
      const settings = { name: title.value.trim(), icon: selected };
      if (register.checked) settings.typeId = typeId(plugin.value, type.value);
      for (const [side] of sides)
        settings[side] = plan[side].filter((s) => s.enabled || s.required).map((s) => s.pin);
      submit(settings, save.checked);
      close();
    } catch (e) {
      error.textContent = e.message;
      error.scrollIntoView({ block: 'nearest' });
    }
  });
  const actions = line('', store, el('div', 'spacer'), button('取消', close), done);
  actions.classList.add('p-actions');
  form.append(error, actions);
  title.focus();
  title.select();
}

export function nodeShelf(list, actions) {
  const body = dialog('我的节点'),
    top = line('', el('span', 'subtle', '插入后独立编辑'), button('导入节点包', actions.open));
  body.append(top);
  if (!list.length)
    body.append(el('p', 'subtle', '框选画布上的节点，按 Ctrl + G 封装并存入这里。'));
  for (const [i, op] of list.entries()) {
    const svg = el('b');
    svg.innerHTML = operationIcon(op);
    const intro = el('div', 'p-summary');
    intro.append(
      el('strong', '', op.name),
      el(
        'small',
        'subtle',
        (op.typeId ? op.typeId + ' · ' : '') +
          op.inputs.length +
          ' 输入 · ' +
          op.outputs.map((p) => typeLabels[p.type]).join('、'),
      ),
    );
    const remove = button('', () => actions.remove(i));
    remove.innerHTML = icon('trash');
    remove.setAttribute('aria-label', '移除 ' + op.name);
    const card = line(
      '',
      svg,
      intro,
      button('导出', () => actions.download(op)),
      remove,
      primary('插入', () => {
        actions.insert(op);
        close();
      }),
    );
    card.classList.add('p-card');
    body.append(card);
  }
}
export function confirmBundle(op, submit) {
  const body = dialog('导入封装节点'),
    svg = el('b');
  svg.innerHTML = operationIcon(op);
  body.append(line('', svg, el('strong', '', op.name)), el('p', 'subtle', op.typeId ?? '独立子图'));
  for (const [key, label] of [
    ['inputs', '输入'],
    ['outputs', '输出'],
  ]) {
    body.append(el('strong', '', label));
    const fields = op[key].map((p) => p.name + ' · ' + typeLabels[p.type]);
    body.append(el('p', 'subtle', fields.join('，') || '无'));
  }
  const error = el('p', 'p-error');
  body.append(
    el(
      'p',
      'subtle',
      '包含 ' + (op.body.nodes.length - 2) + ' 个内部节点。使用内置运算，无需下载插件。',
    ),
    error,
    line(
      '',
      button('取消', close),
      primary('存入我的节点', () => {
        try {
          submit();
          close();
        } catch (e) {
          error.textContent = e.message;
        }
      }),
    ),
  );
}
function numericControls(p, current, preview, done) {
  const row = el('div', 'pair');
  const field = control(p.name, current, 'number'),
    step = p.type === 'integer' ? 1 : (p.step ?? 0.01);
  field.step = p.type === 'integer' ? 1 : 'any';
  field.dataset.step = step;
  if (p.min !== undefined) field.min = p.min;
  if (p.max !== undefined) field.max = p.max;
  const slider = control('调节' + p.name, current, 'range');
  const bounded = p.min !== undefined && p.max !== undefined && p.max > p.min;
  if (bounded) {
    slider.min = p.min;
    slider.max = p.max;
    slider.step = step;
    slider.value = current;
    fill(slider);
    slider.oninput = () => {
      fill(slider);
      field.value = slider.value;
      preview(slider.valueAsNumber);
    };
    slider.onchange = () => done(slider.valueAsNumber);
    row.append(slider);
  }
  field.oninput = () => {
    const v = field.valueAsNumber;
    if (Number.isFinite(v)) {
      if (bounded) {
        slider.value = v;
        fill(slider);
      }
      preview(v);
    }
  };
  field.onchange = () => done(field.valueAsNumber);
  field.onkeydown = (e) => {
    if (e.key === 'Enter') field.blur();
  };
  row.append(field);
  return row;
}
function colorControls(p, current, preview, done) {
  const row = el('div', 'pair'),
    picker = control(p.name, hex(current), 'color');
  const alpha = control(p.name + ' Alpha', current[3], 'number');
  alpha.min = 0;
  alpha.max = 1;
  alpha.step = 0.01;
  const read = () => [
    ...picker.value
      .slice(1)
      .match(/../g)
      .map((x) => parseInt(x, 16) / 255),
    alpha.valueAsNumber,
  ];
  picker.oninput = alpha.oninput = () => preview(read());
  picker.onchange = alpha.onchange = () => done(read());
  row.append(picker, alpha);
  return row;
}
export function inspectParticle(g, ids, actions) {
  const root = $('properties'),
    chosen = g.nodes.filter((n) => ids.includes(n.id) && !internal(n));
  root.replaceChildren();
  const n = ids.length === 1 ? find(g, ids[0]) : null,
    op = n?.operation;
  $('property-title').textContent = n
    ? alias(n)
    : ids.length
      ? '已选 ' + ids.length + ' 个节点'
      : '节点参数';
  $('kind').textContent =
    op?.kind === 'bundle' ? '封装' : op ? (describe(op).category ?? '接口') : '';
  if (!n) {
    if (!ids.length) {
      root.append(
        el('span', 'subtle', '选择节点编辑参数，按住 Shift 拖动可框选。'),
        line('', button('添加节点', actions.add), button('我的节点', actions.library)),
      );
    } else if (chosen.length) {
      root.append(
        el('p', 'subtle', '将保留跨选区的连线，可选择要公开的参数。'),
        primary('封装 ' + chosen.length + ' 个节点', actions.pack),
      );
      for (const item of chosen) root.append(el('div', 'p-item', alias(item)));
    }
    return;
  }
  const def = describe(op);
  if (op.kind === 'bundle') {
    const enter = primary('进入节点', actions.enter);
    root.append(line('', enter, button('编辑接口', actions.edit), button('解包', actions.unpack)));
    if (op.typeId) root.append(el('code', 'p-type-id', op.typeId));
  }
  if (op.kind === 'inlet' || op.kind === 'outlet') {
    root.append(
      el(
        'p',
        'subtle',
        op.kind === 'inlet'
          ? '来自父图的输入可拖到内部节点。'
          : '内部结果连到这里后，可供父图使用。',
      ),
      button('编辑接口', actions.editParent),
    );
    return;
  }
  if (op.kind === 'map' || op.kind === 'measure') {
    const unit = dropdown('量值类型', numeric, op.unit ?? 'float');
    unit.onchange = () => actions.unit(unit.value);
    root.append(label(op.kind === 'map' ? '输出类型' : '输入类型', unit));
  }
  if (op.kind === 'bitmap') {
    if (op.image) {
      const image = el('img', 'p-bitmap');
      image.src = op.image;
      image.alt = '已载入的纹理';
      root.append(image);
    }
    root.append(button(op.image ? '更换贴图' : '选择图片', actions.image));
  }
  for (const p of def.inputs) {
    const linked = g.connections.find((e) => wireKey(e.to) === n.id + ':' + p.key);
    const row = el('div', 'field'),
      name = el('span', '', p.name),
      unit = units[p.type];
    name.title = typeLabels[p.type] + (unit ? ' · ' + unit : '');
    row.append(name);
    if (linked) {
      const node = find(g, linked.from.node);
      const jump = button(alias(node), () => actions.select(node.id));
      const remove = button('×', () => actions.disconnect(linked.to));
      remove.title = '断开' + p.name;
      const connected = line('', jump, remove);
      connected.classList.add('p-linked');
      row.append(connected);
    } else if (fieldType(p) && p.default !== undefined) {
      const render = p.type === 'color' ? colorControls : numericControls;
      row.append(
        render(
          p,
          value(n, p),
          (v) => actions.draft({ id: n.id, key: p.key, value: v }),
          (v) => actions.set({ id: n.id, key: p.key, value: v }),
        ),
      );
    } else row.append(el('span', 'subtle', typeLabels[p.type] + ' · 未连接'));
    root.append(row);
  }
  if (op.kind === 'bundle') {
    root.append(
      line('', button('存入我的节点', actions.store), button('导出节点包', actions.export)),
    );
  } else if (def.description) root.append(el('p', 'subtle p-description', def.description));
  if (def.outputs.length) {
    const outputs = el('div', 'p-output');
    outputs.append(el('small', 'subtle', '输出'));
    for (const p of def.outputs) {
      const b = button(
        p.name === typeLabels[p.type] ? p.name : p.name + ' · ' + typeLabels[p.type],
        () => actions.pin(n.id, p.key),
      );
      b.title = '预览此输出';
      outputs.append(b);
    }
    root.append(outputs);
  }
}
