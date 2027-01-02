import { codeField, extraction, locate, portsDialog, watchDraft } from './wgsl.mjs';
import * as graph from './graph.mjs';
import { fill } from './fields.mjs';
import { $, el, typeMark, icon, nodeIcon, gradientMode } from './board.mjs';
import { colorButton } from './node-color.mjs';
import { describe } from './port-hints.mjs';
import { paletteBounds, purposeLabel, purposes } from './picker-purpose.mjs';
import { family } from './node-actions.mjs';
import { mathLabels } from './math-labels.mjs';
const inspector = globalThis.BaeInspectorV1;
const language = () => document.documentElement.lang.startsWith('en') ? 'en' : 'zh';
function local(zh, en) { return language() === 'en' ? en : zh; }
export function button(text, fn) {
  const b = el('button', '', text);
  b.onclick = fn;
  return b;
}
function field(text, ...items) {
  return inspector.field({key:text, label:text, lang:language(), controls:items});
}
function inspectorName(n) {
  const op = n.operation;
  if (n.display_name) return n.display_name;
  const name = family(op.kind)?.[language()];
  if (name) return name;
  if (language() === 'zh') return graph.title(op) || n.id;
  if (op.kind === 'math' && mathLabels[op.operation]) return mathLabels[op.operation][1];
  if (op.kind === 'color_math' && op.operation === 'mix') return 'Color Mix';
  if (op.kind === 'uv_mapping') return 'UV Mapping';
  return (op.operation || op.kind).split('_').map(part =>
    part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}
function dropdown(options, current, onChange) {
  const s = el('select');
  for (const [value, text] of Object.entries(options))
    s.add(new Option(text, value, false, value === current));
  s.onchange = () => onChange(s.value);
  return s;
}
export function inspect(app, selected, action, draft, camera) {
  const g = app.current.graph,
    p = $('properties');
  const settings = p.dataset.selected === selected && p.dataset.settings === 'true';
  p.dataset.selected = selected ?? '';
  p.dataset.settings = String(settings);
  p.classList.remove('parameters', 'gradient-properties');
  p.replaceChildren();
  $('remove').disabled = !selected;
  const n = graph.visible(g).find((a) => a.id === selected);
  $('kind').textContent = n?.id || '';
  const title = $('property-title');
  title.textContent = n ? inspectorName(n) : local('节点参数', 'Node settings');
  title.title = n ? `${title.textContent} · ${n.id}` : '';
  const setup = $('property-settings');
  setup.hidden = !n?.operation.outputs?.length || n.operation.kind !== 'wgsl';
  setup.toggleAttribute('data-active', settings);
  setup.textContent = settings ? local('返回参数','Parameters') : local('控件设置','Controls');
  setup.setAttribute('aria-pressed', String(settings));
  setup.onclick = () => {
    p.dataset.settings = String(!settings);
    draft();
    inspect(app, selected, action, draft, camera);
    p.closest('.inspector').scrollTop = 0;
    setup.focus({preventScroll:true});
  };
  if (!n) {
    p.append(el('span', 'subtle', '选择画布中的节点以编辑属性'));
    return;
  }
  const op = n.operation,
    send = (key, value) => action('node_set', { id: n.id, key, value });
  const custom = op.kind === 'wgsl' && op.outputs?.length;
  if (op.kind === 'camera') return camera.mount(p);
  const revision = app.status().revision;
  const incoming = key => g.connections.find(c => c.to.node === n.id && c.to.port === key &&
    graph.visible(g).some(node => node.id === c.from.node));
  function linkedField(key, label, type, wire) {
    const detail = type ? `${key} · ${describe(op, 'inputs', key, type).text} · ${type}` : key;
    return inspector.field({
      key, label, detail, state:'linked', source:wire.from, lang:language(),
      mark:type && typeMark(type),
      onDisconnect() {
        if (revision !== app.status().revision) return;
        const current = incoming(key);
        if (current?.from.node === wire.from.node && current?.from.port === wire.from.port)
          action('node_disconnect', { to:wire.to });
      },
    });
  }
  function passive(key, label, type, state, text) {
    const detail = type ? `${key} · ${describe(op, 'inputs', key, type).text} · ${type}` : undefined;
    return inspector.field({key,label,state,text,detail,lang:language(),mark:type && typeMark(type)});
  }
  const mappingNames = {
    coordinate:local('坐标','Coordinate'), translation:local('平移','Offset'),
    rotation:local('旋转','Rotation'), scale:local('缩放','Scale'), pivot:local('中心','Pivot'),
  };
  function coordinateField() {
    const port = app.ports(op).inputs.find(([key]) => key === 'coordinate');
    if (!port) return;
    const [key, type] = port;
    const wire = incoming(key);
    const bound = g.connections.some(({to}) => to.node === n.id && to.port === key);
    p.append(wire ? linkedField(key, mappingNames.coordinate, type, wire)
      : passive(key, mappingNames.coordinate, type, bound ? 'readonly' : 'waiting'));
  }
  function valueField(key, name, value, publish = false) {
    const type = publish?.type || (op.kind === 'uv_mapping' ?
      (key === 'rotation' ? 'float' : 'vec2') : undefined);
    const wire = incoming(key);
    if (wire) {
      p.append(linkedField(key, name, type, wire));
      return;
    }
    const values = [value].flat(),
      controls = [], numbers = [];
    const unit = publish?.control === 'angle' || op.kind === 'uv_mapping' && key === 'rotation'
      ? '°' : op.kind === 'uv_mapping' && key === 'scale' ? '×' : undefined;
    const axes = values.length === 2 || values.length === 3
      ? (op.kind === 'gradient' ? ['U', 'V'] :
        describe(op, key === 'value' && op.kind !== 'wgsl' ? 'outputs' : 'inputs',
          key, `vec${values.length}`).axes)
      : null;
    function number(i) {
      function read(value) {
        const v = values.slice();
        v[i] = value;
        return v.length === 1 ? v[0] : v;
      }
      const control = inspector.number({
        value:values[i], unit, label:axes ? `${name} ${axes[i]}` : name,
        onPreview(value) {
          if (controls[0]?.type === 'range') {
            controls[0].value = value;
            fill(controls[0]);
          }
          draft({id:n.id,key,value:read(value)});
        },
        onCommit(value) {
          if (revision === app.status().revision) send(key, read(value));
        },
        onCancel() {
          if (controls[0]?.type === 'range') {
            controls[0].value = values[0];
            fill(controls[0]);
          }
          draft();
        },
      });
      numbers.push(control);
      if (!axes) return control.element;
      const axis = el('label', 'bai-axis', axes[i]);
      axis.append(control.element);
      return axis;
    }
    if (custom && settings) {
      controls.push(el('code', 'subtle', key));
    } else if (publish?.control === 'checkbox') {
      const check = el('input');
      check.type = 'checkbox';
      check.checked = !!value;
      check.setAttribute('aria-label', name);
      check.onchange = () => send(key, Number(check.checked));
      const l = el('label');
      l.append(check, '启用');
      controls.push(l);
    } else if (publish?.control === 'popup') {
      const s = dropdown(
        Object.fromEntries(publish.choices.map((v, i) => [i + 1, v])),
        String(value),
        (v) => send(key, Number(v)),
      );
      s.setAttribute('aria-label', name);
      controls.push(s);
    } else if (values.length === 4) {
      const chip = colorButton(app, draft, n.id, key, name, value);
      chip.disabled = g.connections.some(({ from, to }) =>
        to.node === n.id && to.port === key &&
        g.nodes.some((source) => source.id === from.node && source.operation.kind !== 'parameter'));
      controls.push(chip);
    } else {
      if (publish?.type === 'float' && (!publish.control || publish.control === 'slider')) {
        const extent = Math.max(1, Math.abs(value) * 2);
        const range = el('input');
        range.type = 'range';
        range.className = 'bai-slider';
        [range.min, range.max] = publish.range ?? [-extent, extent];
        range.step = 'any';
        range.value = value;
        fill(range);
        range.setAttribute('aria-label', name + ' 滑块');
        range.oninput = () => {
          fill(range);
          numbers[0].show(range.value);
          draft({ id: n.id, key, value: range.valueAsNumber });
        };
        range.onchange = () => send(key, range.valueAsNumber);
        controls.push(range);
      }
      values.forEach((_, i) => controls.push(number(i)));
    }
    if (publish && (!custom || settings)) {
      const check = el('input');
      check.type = 'checkbox';
      check.setAttribute('aria-label', local('公开 ', 'Expose ') + name);
      if (op.kind === 'wgsl') {
        check.checked = publish.expose !== false;
        check.onchange = () =>
          action('wgsl_set', {
            id: n.id,
            inputs: op.inputs.map((i) => (i.key === key ? { ...i, expose: check.checked } : i)),
            outputs: op.outputs,
          });
      } else {
        check.checked = g.public_parameters.some((v) => v.id === key);
        check.onchange = () => action('parameter_publish', { key, enabled: check.checked });
      }
      const label = el('label', 'property-publish', local('公开', 'Expose'));
      label.append(check);
      label.title = local('在 BAE 效果控件中显示', 'Show in BAE effect controls');
      const valueControls = el('div', 'property-publish-values');
      valueControls.append(...controls);
      controls.splice(0, controls.length, valueControls, label);
    }
    p.append(inspector.field({key,label:name,controls,lang:language(),mark:type && typeMark(type),
      detail:type ? `${key} · ${describe(op, 'inputs', key, type).text} · ${type}` : undefined}));
  }
  if (custom) {
    const inputs = op.inputs ?? [],
      outputs = op.outputs;
    p.classList.add('parameters');
    const rows = inputs.map(input => ({input, wire:incoming(input.key)}));
    const editable = ({input, wire}) => input.default != null && !wire;
    function appendInput({input, wire}) {
      const {key, type} = input;
      const label = (language() === 'en' ? input.english_name || input.name : input.name || input.english_name) || key;
      if (wire) p.append(linkedField(key, label, type, wire));
      else if (input.default == null) p.append(passive(key, label, type, 'waiting'));
      else valueField(key, label, input.default, input);
    }
    if (settings) {
      rows.filter(editable).forEach(appendInput);
      const head = el('div', 'property-heading');
      head.append(
        el('strong', '', local('输入端口', 'Input ports')),
        button(local('编辑端口', 'Edit ports'), () =>
          portsDialog(dialog(local('编辑 WGSL 端口', 'Edit WGSL ports')), app, n, draft)),
      );
      p.append(head);
      rows.filter(row => !editable(row)).forEach(appendInput);
      p.append(el('span', 'subtle', local(
        '公开的参数会显示在 BAE 效果控件中。接线后，参数由连线控制。',
        'Exposed parameters appear in BAE effect controls. Connected inputs follow their source.',
      )));
    } else rows.forEach(appendInput);
    function edit(definition, index = 0) {
      let params = inputs;
      const body = dialog(definition ? '编辑端口' : (n.display_name || 'WGSL') + ' · 输出表达式'),
        msg = el('div', 'invalid');
      const fields = definition
        ? [{ key: '端口定义', expression: JSON.stringify({ inputs, outputs }, null, 2) }]
        : outputs;
      const tabs = el('div', 'output-tabs'),
        panes = [];
      if (definition)
        body.append(
          el(
            'p',
            'subtle',
            '保留已接线的 key 和类型。输入的 default 为默认值，expose 设为 false 可隐藏控件。',
          ),
        );
      else {
        tabs.setAttribute('role', 'group');
        tabs.setAttribute('aria-label', '选择编辑的输出');
        body.append(tabs);
      }
      function show(i) {
        panes.forEach(({ pane, tab }, j) => {
          pane.hidden = i !== j;
          tab.setAttribute('aria-pressed', String(i === j));
        });
        const tab = panes[i]?.tab;
        if (tab)
          tabs.scrollLeft = Math.max(
            0,
            tab.offsetLeft + tab.offsetWidth / 2 - tabs.clientWidth / 2,
          );
      }
      const codes = fields.map((o, i) => {
        const t = el('textarea');
        t.rows = definition ? 18 : 7;
        t.spellcheck = false;
        t.value = o.expression;
        t.setAttribute('aria-label', o.key);
        t.onkeydown = (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') apply.click();
        };
        if (!definition) {
          const pane = el('div', 'expression-pane'),
            line = el('div', 'expression-title');
          const tab = button('', () => {
            show(i);
            t.focus({ preventScroll: true });
          });
          tab.setAttribute('aria-label', '编辑输出 ' + o.key);
          tab.title = o.key + ' · ' + o.type;
          tab.append(typeMark(o.type), el('span', '', o.key));
          panes.push({ pane, tab });
          tabs.append(tab);
          const extract = extraction(
            t,
            o.key,
            () => ({ kind: 'wgsl', ...read() }),
            (op) => {
              params = op.inputs;
              t.value = op.outputs[i].expression;
              t.dispatchEvent(new Event('input', { bubbles: true }));
              msg.className = 'subtle';
              msg.textContent = '将公开「' + params.at(-1).name + '」，应用更改后生效。';
            },
          );
          line.append(el('span', 'subtle', '输出类型 · ' + o.type), extract);
          pane.append(
            line,
            codeField(t, () => params.map((p) => p.key)),
          );
          body.append(pane);
        } else body.append(t);
        return t;
      });
      const revision = app.status().revision;
      const read = () =>
        definition
          ? JSON.parse(codes[0].value)
          : {
              inputs: params,
              outputs: outputs.map((o, i) => ({ ...o, expression: codes[i].value })),
            };
      const apply = button('应用更改', () => {
        try {
          if (app.status().revision !== revision) throw Error('节点图已更改，请重新打开编辑器。');
          const ports = read();
          app.apply('wgsl_set', { id: n.id, inputs: ports.inputs, outputs: ports.outputs });
          $('info').close();
        } catch (e) {
          msg.className = 'invalid';
          msg.textContent = e.message;
          if (!definition) locate(e.message, outputs, codes, show);
        }
      });
      apply.className = 'primary';
      const actions = el('div', 'expression-actions');
      actions.append(
        msg,
        button('取消', () => $('info').close()),
        apply,
      );
      body.append(actions);
      watchDraft(body, app, n, draft, read);
      show(index);
      codes[index].focus({ preventScroll: true });
    }
    const heading = el('div', 'property-heading');
    heading.append(
      el('strong', '', '输出端口'),
      button('编辑输出表达式', () => edit(false)),
    );
    p.append(heading);
    outputs.forEach((o, i) => {
      const row = button('', () => edit(false, i));
      row.className = 'output-line';
      row.title = o.expression;
      row.setAttribute('aria-label', '编辑表达式 ' + o.key);
      row.append(
        typeMark(o.type),
        el('span', '', o.key),
        el('code', '', settings ? o.type : o.expression),
      );
      p.append(row);
    });
    if (settings) p.append(button('编辑端口 JSON', () => edit(true)));
    return;
  }
  if (op.kind === 'wgsl') {
    const code = el('textarea');
    code.value = op.expression;
    code.spellcheck = false;
    code.rows = 10;
    code.maxLength = 2048;
    code.setAttribute('aria-label', 'WGSL 表达式');
    const msg = el('div', 'subtle');
    const apply = button('应用代码', () => {
      try {
        app.apply('node_set', { id: n.id, key: 'expression', value: code.value });
      } catch (e) {
        msg.textContent = e.message;
        msg.className = 'invalid';
        locate(e.message, [], [code]);
      }
    });
    apply.className = 'primary';
    code.oninput = () => {
      draft({ id: n.id, key: 'expression', value: code.value });
      msg.textContent = '代码尚未应用';
      msg.className = 'subtle';
    };
    code.onkeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') apply.click();
    };
    const extract = extraction(
      code,
      'color',
      () => ({ ...op, expression: code.value }),
      (ports) => {
        app.apply('wgsl_set', { id: n.id, inputs: ports.inputs, outputs: ports.outputs });
      },
      true,
    );
    p.append(
      el('span', 'subtle', 'uv · vec2f　time · 秒' + (op.input ? '　color · 输入 RGBA' : '')),
      codeField(code, () => (op.input ? ['color'] : [])),
      extract,
      msg,
      apply,
      el(
        'span',
        'subtle',
        '输入一条返回 vec4f 的表达式，不加分号。按 Ctrl + Enter 应用，支持撤销。',
      ),
    );
  }
  if (op.kind === 'gradient') {
    p.classList.add('gradient-properties');
    p.append(
      field(
        '渐变模式',
        gradientMode(op.mode, (v) => send('mode', v)),
      ),
    );
    coordinateField();
    for (const [key, [name, englishName]] of Object.entries(graph.fields))
      valueField(key, local(name, englishName), n.input_defaults[key].value, true);
    p.append(el('span', 'subtle', local(
      '勾选「公开」后，可以在 BAE 效果控件中调节该参数。',
      'Select Expose to make this parameter available in BAE effect controls.',
    )));
  }
  if (Object.hasOwn(op, 'value'))
    valueField('value', op.kind === 'color' ? '颜色' : '数值', op.value);
  if (op.kind === 'uv_mapping') {
    coordinateField();
    for (const [key, v] of Object.entries(graph.mapping)) {
      valueField(
        key,
        mappingNames[key],
        n.input_defaults?.[key]?.value ?? v,
      );
    }
  }
  if (op.kind === 'sample_image')
    p.append(
      field(
        '坐标空间',
        dropdown({ uv: 'UV', pixels: '像素' }, op.coordinates, (v) => send('coordinates', v)),
      ),
    );
  if (op.value_type)
    p.append(
      field(
        '数值类型',
        dropdown(
          { ...(op.kind === 'math' && !['dot','length','normalize'].includes(op.operation) ? { float: 'Float' } : {}), vec2: 'Vec2', vec3: 'Vec3' },
          op.value_type,
          (v) => send('value_type', v),
        ),
      ),
    );
  if (!['gradient', 'uv_mapping'].includes(op.kind)) {
    const { inputs, outputs } = app.ports(op);
    for (const [port, type] of inputs) {
      const c = incoming(port);
      p.append(c ? linkedField(port, port, type, c) : passive(port, port, type, 'waiting'));
    }
    if (outputs.length)
      p.append(passive('outputs', local('输出类型', 'Outputs'), null, 'readonly',
        outputs.map(([key,type]) => `${key} · ${type}`).join(' / ')));
  }
}
const categories = {
  '通道 / Channels': ['channels'],
  '转换 / Convert': ['convert'],
  输入源: ['uv', 'image', 'position', 'resolution', 'time', 'frame_index', 'camera'],
  程序化: ['procedural'],
  场: ['field'],
  自定义: ['wgsl'],
  颜色处理: [
    'sample_image',
    'gradient',
    'color',
    'color_math',
    'combine_color',
    'split_color',
    'color_output',
  ],
  空间与向量: [
    'uv_mapping',
    'project_point',
    'vec2',
    'vec3',
    'split_vec2',
    'split_vec3',
    'combine_vec2',
    'combine_vec3',
    'splat',
  ],
  数值运算: ['float', 'math'],
};
function group(kind, key) {
  if (kind) return Object.keys(categories).find((k) => categories[k].includes(kind)) || '其他';
  if (key === 'new-blank-graph') return local('图像节点图', 'Image Graph');
  if (key === 'procedural-field') return '程序化';
  if (key === 'local-fields') return '场';
  if (key.startsWith('camera-')) return '摄影机 · 增强版';
  if (['tidal-light', 'aurora', 'pulse-ports', 'prism-dial'].includes(key)) return 'WGSL';
  return '基础';
}

export function picker(title, items, anchor, context, showMatchNames = true) {
  const d = $('picker'),
    input = d.querySelector('input'),
    list = d.querySelector('.list'),
    rail = d.querySelector('.picker-rail'),
    selector = d.querySelector('.picker-purpose'),
    close = d.querySelector('.picker-close'),
    nodes = title === '节点';
  const en = document.documentElement.lang.startsWith('en');
  const local = (zh, english) => en ? english : zh;
  const origin = anchor instanceof HTMLElement ? anchor : anchor.returnFocus ?? $('board');
  const originLabel = d.querySelector('.picker-context');
  originLabel.hidden = !context;
  originLabel.textContent = context?.label ?? '';
  originLabel.title = originLabel.textContent;
  d.classList.toggle('node-picker', nodes);
  d.querySelector('strong').textContent = nodes ? local('添加节点', 'Add node') : title;
  d.setAttribute('aria-label', context?.label ?? (nodes ? local('添加节点', 'Add node') : '选择' + title));
  input.value = '';
  input.placeholder = context?.placeholder ??
    (nodes ? local('搜索节点、用途或类别', 'Search nodes or purposes') : '搜索' + title + '…');
  input.setAttribute('aria-label', context ? `${input.placeholder} · ${context.label}` : input.placeholder);
  selector.setAttribute('aria-label', local('节点用途', 'Node purpose'));
  close.setAttribute('aria-label', local('关闭', 'Close'));
  close.onclick = () => d.close();
  close.hidden = !nodes;
  selector.hidden = true;
  rail.hidden = true;
  let purpose = 'all';
  const accepts = (row, id) => id === 'all' || row[4]?.purposes?.includes(id);
  const slots = Object.keys(purposes).filter(id => id === 'all' || items.some(row => accepts(row, id)));
  const countKeys = rows => new Set(rows.map(row => row[4]?.familyId ?? row)).size;
  function filter(id, focus) {
    purpose = id;
    detail = null;
    draw();
    if (focus) input.focus({ preventScroll:true });
  }
  selector.replaceChildren(...(nodes ? slots.map(id => new Option(purposeLabel(id,en), id)) : []));
  selector.onchange = () => filter(selector.value, false);
  const choices = new Map(nodes ? slots.map(id => [id, button('', () => filter(id, true))]) : []);
  rail.replaceChildren(...choices.values());
  const groups = new Map(
    (nodes ? Object.keys(categories) : [local('图像节点图', 'Image Graph'), '程序化', '场', 'WGSL', '基础', '摄影机 · 增强版']).map((k) => [
      k,
      [],
    ]),
  );
  for (const item of items) {
    const category = group(item[3], item[1]);
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(item);
  }
  let active, detail, previous, chosen = false;
  const hover = (b, scroll) => {
    active?.classList.remove('current');
    active = b;
    b?.classList.add('current');
    if (!scroll || !b) return;
    if (!nodes) return b.scrollIntoView({ block: 'nearest' });
    const row = b.getBoundingClientRect(), pane = list.getBoundingClientRect();
    if (row.top < pane.top) list.scrollTop += row.top - pane.top;
    else if (row.bottom > pane.bottom) list.scrollTop += row.bottom - pane.bottom;
  };
  function back() {
    detail = null;
    draw();
    if (previous) {
      hover(list.querySelectorAll('button')[previous.index], false);
      list.scrollTop = previous.scroll;
    }
    input.focus({preventScroll:true});
  }
  function draw() {
    list.replaceChildren();
    const query = input.value.trim().toLowerCase();
    const exact = row => [row[1], row[4]?.legacy].some(s => s?.toLowerCase() === query);
    const direct = nodes && !detail && query && items.some(exact);
    const matchesQuery = (row, label) => {
      if (direct) return exact(row);
      const [name, key, , , meta] = row;
      const aliases = (meta?.purposes ?? []).flatMap(id => purposes[id]);
      const terms = [name, key, label, meta?.aliases, ...aliases].join(' ').toLowerCase();
      return query.split(/\s+/).every(word => terms.includes(word));
    };
    if (nodes) {
      const filtered = items.filter(row => matchesQuery(row, group(row[3], row[1])));
      for (const [id, b] of choices) {
        const label = purposeLabel(id,en), count = countKeys(filtered.filter(row => accepts(row,id)));
        const text = label + ' (' + count + ')';
        b.replaceChildren(el('span', '', label), el('small', '', String(count)));
        b.title = text;
        b.setAttribute('aria-pressed', String(id === purpose));
        const option = [...selector.options].find(option => option.value === id);
        option.textContent = text;
      }
      selector.value = purpose;
      selector.title = selector.selectedOptions[0]?.textContent ?? '';
    }
    for (const [label, entries] of groups) {
      if (detail && detail.label !== label) continue;
      const matches = new Map();
      for (const row of detail ? detail.rows : entries) {
        const meta = row[4];
        if (!detail && (!accepts(row,purpose) || !matchesQuery(row,label))) continue;
        const id = detail ? row : meta?.familyId ?? row;
        if (!matches.has(id)) matches.set(id, []);
        matches.get(id).push(row);
      }
      if (!matches.size) continue;
      if (detail) list.append(button(local('‹ 返回', '‹ Back'), back));
      const headings = {
        输入源:'Inputs', 程序化:'Procedural', 场:'Fields', 自定义:'Custom',
        颜色处理:'Color', 空间与向量:'Space & vectors', 数值运算:'Math', 其他:'Other',
      };
      list.append(el('div', 'picker-category', detail?.title ?? (en && nodes ? headings[label] ?? label : label)));
      for (const rows of matches.values()) {
        const [name, key, fn, kind, meta] = rows[0];
        const title = rows.length > 1 ? meta.label : name;
        const b = button('', () => {
          if (rows.length > 1) {
            previous = { index:[...list.querySelectorAll('button')].indexOf(b), scroll:list.scrollTop };
            detail = {label, rows, title};
            draw();
            input.focus({preventScroll:true});
            return;
          }
          chosen = true;
          d.close();
          fn();
        });
        b.innerHTML = kind
          ? nodeIcon(['procedural', 'field'].includes(kind) ? 'wgsl' : kind)
          : icon(label === 'WGSL' ? 'wgsl' : key.startsWith('camera-') ? 'camera' : 'graph');
        const caption = el('span', '', title + (rows.length > 1 ? '  ›' : ''));
        b.append(caption);
        b.title = rows.length > 1 ? title : `${name} · ${key}`;
        if (nodes && showMatchNames && query && !detail && rows.length > 1) {
          const names = rows.map(([name]) => name);
          const summary = el('span', 'picker-match-summary');
          summary.append(el('span', 'picker-match-names', names.slice(0, 2).join(local('、', ', '))));
          if (names.length > 2) summary.append(el('small', '', `+${names.length - 2}`));
          caption.classList.add('picker-match-caption');
          caption.append(summary);
          b.title = [title, ...names].join('\n');
        }
        b.onpointermove = () => hover(b, false);
        b.onfocus = () => hover(b, false);
        list.append(b);
      }
    }
    if (!list.children.length)
      list.append(el('p', 'subtle', context?.empty ?? local('没有匹配项', 'No matching nodes')));
    list.scrollTop = 0;
    hover(detail ? null : list.querySelector('button'), false);
  }
  input.oninput = () => { detail = null; draw(); };
  d.oncancel = e => { if (detail) { e.preventDefault(); back(); } };
  input.onkeydown = (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (detail) back(); else d.close();
      return;
    }
    if (!active && !detail) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      active?.click();
    } else if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      const all = [...list.querySelectorAll('button')].slice(detail ? 1 : 0);
      if (!active) return hover(e.key === 'ArrowDown' ? all[0] : all.at(-1), true);
      hover(
        all[(all.indexOf(active) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length],
        true,
      );
    }
  };
  input.oninput();
  d.showModal();
  if (nodes) {
    const board = $('board'), toolbar = document.querySelector('body > header'),
      footer = document.querySelector('body > footer');
    const place = () => {
      if (!d.open) return;
      const rect = anchor.getBoundingClientRect?.() ?? anchor;
      const bounds = paletteBounds(rect, board.getBoundingClientRect(),
        toolbar.getBoundingClientRect(), footer.getBoundingClientRect(),
        { width: innerWidth, height: innerHeight, coarse: matchMedia('(pointer: coarse)').matches });
      if (!bounds) return d.close();
      const focus = (bounds.wide && document.activeElement === selector) ||
        (!bounds.wide && rail.contains(document.activeElement));
      d.classList.toggle('picker-compact', bounds.compact);
      for (const key of ['left', 'top', 'width', 'height']) d.style[key] = bounds[key] + 'px';
      rail.hidden = !bounds.wide;
      selector.hidden = bounds.wide;
      if (focus) input.focus({ preventScroll:true });
    };
    const observer = new ResizeObserver(place);
    for (const region of [board, toolbar, footer]) observer.observe(region);
    window.addEventListener('resize', place);
    d.addEventListener('close', () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      d.classList.remove('picker-compact');
      for (const key of ['width','height']) d.style[key] = '';
      if (!chosen) (origin.isConnected ? origin : board).focus({ preventScroll:true });
    }, { once:true });
    place();
  } else {
    const rect = anchor.getBoundingClientRect?.() ?? anchor;
    d.style.left = Math.max(6, Math.min(rect.left, innerWidth - d.offsetWidth - 6)) + 'px';
    d.style.top = Math.max(6, Math.min(rect.bottom + 2, innerHeight - d.offsetHeight - 6)) + 'px';
  }
  input.focus({ preventScroll: true });
}
export function dialog(title) {
  const d = $('info');
  d.querySelector('strong').textContent = title;
  const body = d.querySelector('.body');
  body.replaceChildren();
  body.onkeydown = null;
  d.showModal();
  return body;
}
export function connection(count, selected = []) {
  const body = dialog('WebMCP · 浏览器工具');
  const config = {
    mcpServers: {
      'chrome-devtools': {
        command: 'npx',
        args: [
          '-y',
          'chrome-devtools-mcp@1.17.0',
          '--isolated',
          '--categoryExperimentalWebmcp',
          '--chromeArg=--enable-features=WebMCP',
          '--no-usage-statistics',
          '--no-performance-crux',
        ],
      },
    },
  };
  const code = JSON.stringify(config, null, 2);
  if (selected.length) {
    const prompt =
      '请用当前标签页的 WebMCP 读取 selection_get，仅修改我在画布上选中的节点。用 selection_preview 比较修改前后的同一帧，保留其他节点、连线和控件编号。请先让我在网页里查看预览，等我确认后再用 selection_apply 应用。我的需求是';
    const line = el('div', 'scope-prompt');
    const copy = button('复制局部编辑指令', async () => {
      try {
        await navigator.clipboard.writeText(prompt);
        copy.textContent = '已复制，粘贴后补充需求';
      } catch {
        if (!line.querySelector('pre')) line.append(el('pre', '', prompt));
      }
    });
    line.append(
      el('strong', '', '选中 ' + selected.length + ' 个节点'),
      el('p', '', selected.join(' · ')),
      copy,
    );
    body.append(line);
  }
  body.append(
    el('strong', '', count ? `当前页面已注册 ${count} 个工具` : '此浏览器尚未启用 WebMCP'),
    el(
      'p',
      '',
      '将下列配置合入支持 stdio 的 MCP 客户端。重启客户端，要求助手在它启动的独立 Chrome 窗口中打开本页。工具仅操作该标签页中的节点图。',
    ),
    el('pre', '', code),
    button('复制配置', async (e) => {
      try {
        await navigator.clipboard.writeText(code);
        e.target.textContent = '已复制';
      } catch {
        e.target.textContent = '请手动复制上方配置';
      }
    }),
    el(
      'p',
      '',
      `示例指令　打开 ${location.origin + location.pathname}?template=tidal-light，用 list_webmcp_tools 查看工具，再用 execute_webmcp_tool 将环形坐标的半径改成 0.32。`,
    ),
    el('p', '', '工具注册状态不代表已有 AI 连接。请仅向信任的客户端开放浏览器操作权限。'),
  );
}
