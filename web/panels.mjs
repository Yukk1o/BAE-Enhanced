import { codeField, locate, portsDialog, watchDraft } from './wgsl.mjs';
import * as graph from './graph.mjs';
import { $, el, hex, typeMark } from './board.mjs';
export function button(text, fn) {
  const b = el('button', '', text);
  b.onclick = fn;
  return b;
}
function field(text, ...items) {
  const f = el('div', 'field'),
    pair = el('div', 'pair');
  pair.append(...items);
  f.append(el('span', '', text), pair);
  return f;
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
  p.classList.remove('parameters');
  p.replaceChildren();
  $('remove').disabled = !selected;
  const n = graph.visible(g).find((a) => a.id === selected);
  $('kind').textContent = n?.id || '';
  if (!n) {
    p.append(el('span', 'subtle', '选择画布中的节点以编辑属性'));
    return;
  }
  const op = n.operation,
    send = (key, value) => action('node_set', { id: n.id, key, value });
  const custom = op.kind === 'wgsl' && op.outputs?.length;
  if (op.kind === 'camera') return camera.mount(p);
  if (!custom) p.append(el('strong', '', graph.title(op)));
  function valueField(key, name, value, publish = false) {
    const values = [value].flat(),
      controls = [];
    function number(i) {
      const input = el('input');
      input.type = 'number';
      input.value = values[i];
      input.step = 'any';
      input.setAttribute('aria-label', name + ' ' + (values.length === 4 ? 'Alpha' : 'XYZ'[i]));
      function read() {
        const v = values.slice();
        v[i] = input.valueAsNumber;
        return v.length === 1 ? v[0] : v;
      }
      input.oninput = () => {
        if (Number.isFinite(input.valueAsNumber)) draft({ id: n.id, key, value: read() });
      };
      input.onchange = () => {
        if (!Number.isFinite(input.valueAsNumber)) {
          draft();
          inspect(app, selected, action, draft, camera);
          return;
        }
        send(key, read());
      };
      return input;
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
      const c = el('input');
      c.type = 'color';
      c.value = hex(value);
      c.setAttribute('aria-label', name);
      const read = () => [
        ...c.value
          .slice(1)
          .match(/../g)
          .map((x) => parseInt(x, 16) / 255),
        value[3],
      ];
      c.oninput = () => draft({ id: n.id, key, value: read() });
      c.onchange = () => send(key, read());
      const alpha = number(3);
      alpha.className = 'alpha';
      alpha.title = 'Alpha';
      controls.push(c, alpha);
    } else {
      if (publish?.type === 'float' && (!publish.control || publish.control === 'slider')) {
        const extent = Math.max(1, Math.abs(value) * 2);
        const range = el('input');
        range.type = 'range';
        [range.min, range.max] = publish.range ?? [-extent, extent];
        range.step = 'any';
        range.value = value;
        range.setAttribute('aria-label', name + ' 滑块');
        range.oninput = () => {
          controls[1].value = range.value;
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
      if (op.kind === 'wgsl') {
        check.checked = publish.expose !== false;
        check.setAttribute('aria-label', '公开 ' + key);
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
      const label = el('label');
      label.append(check, '公开');
      label.title = '在 BAE 效果控件中显示';
      controls.push(label);
    }
    if (custom) {
      const row = field(name, ...controls);
      row.firstChild.prepend(typeMark(publish.type));
      row.firstChild.title = `${key} · ${publish.type}`;
      if (publish.control === 'angle' && !settings) row.lastChild.append(el('span', 'unit', '°'));
      if (publish.control === 'checkbox' && !settings) row.lastChild.classList.add('boolean');
      if (controls[0]?.type === 'range' && !settings) row.classList.add('full-slider');
      p.append(row);
    } else p.append(field(name, ...controls));
  }
  if (custom) {
    const inputs = op.inputs ?? [],
      outputs = op.outputs;
    p.classList.add('parameters');
    const tabs = el('div', 'parameter-tabs');
    for (const [id, title] of ['参数', '控件设置'].entries()) {
      const tab = button(title, () => {
        p.dataset.settings = String(!!id);
        inspect(app, selected, action, draft, camera);
        p.querySelectorAll('.parameter-tabs button')[id].focus({ preventScroll: true });
      });
      tab.setAttribute('aria-pressed', String(!!id === settings));
      tabs.append(tab);
    }
    p.append(tabs);
    if (settings) {
      const head = el('div', 'property-heading');
      head.append(
        el('strong', '', '输入端口'),
        button('编辑端口', () => portsDialog(dialog('编辑 WGSL 端口'), app, n, draft)),
      );
      p.append(head);
    }
    for (const input of inputs) {
      const key = input.key,
        label = input.name || input.english_name || key;
      const c = g.connections.find((c) => c.to.node === n.id && c.to.port === key);
      if (c || input.default == null) {
        const row = field(
          label,
          c
            ? button(`${c.from.node}.${c.from.port} ×`, () =>
                action('node_disconnect', { to: c.to }),
              )
            : el('small', '', '等待接线'),
        );
        row.firstChild.prepend(typeMark(input.type));
        p.append(row);
      } else valueField(key, label, input.default, input);
    }
    if (settings)
      p.append(el('span', 'subtle', '公开的参数会显示在 BAE 效果控件中。接线后，参数由连线控制。'));
    function edit(definition, index = 0) {
      const body = dialog(definition ? '编辑端口' : '编辑输出表达式'),
        msg = el('div', 'invalid');
      const fields = definition
        ? [{ key: '端口定义', expression: JSON.stringify({ inputs, outputs }, null, 2) }]
        : outputs;
      body.append(
        el(
          'p',
          'subtle',
          definition
            ? '保留已接线的 key 和类型。输入的 default 为默认值，expose 设为 false 可隐藏控件。'
            : '每个输出使用一条表达式，可引用输入名、uv 和 time。',
        ),
      );
      const codes = fields.map((o) => {
        const t = el('textarea');
        t.rows = definition ? 18 : 4;
        t.spellcheck = false;
        t.value = o.expression;
        t.setAttribute('aria-label', o.key);
        t.onkeydown = (e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') apply.click();
        };
        if (!definition) body.append(el('span', '', `${o.key} · ${o.type}`));
        body.append(definition ? t : codeField(t, () => inputs.map((i) => i.key)));
        return t;
      });
      const revision = app.status().revision;
      const read = () =>
        definition
          ? JSON.parse(codes[0].value)
          : { inputs, outputs: outputs.map((o, i) => ({ ...o, expression: codes[i].value })) };
      const apply = button('应用更改', () => {
        try {
          if (app.status().revision !== revision) throw Error('节点图已更改，请重新打开编辑器。');
          const ports = read();
          app.apply('wgsl_set', { id: n.id, inputs: ports.inputs, outputs: ports.outputs });
          $('info').close();
        } catch (e) {
          msg.textContent = e.message;
          if (!definition) locate(e.message, outputs, codes);
        }
      });
      apply.className = 'primary';
      body.append(msg, apply);
      watchDraft(body, app, n, draft, read);
      codes[index].focus();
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
    p.append(
      el('span', 'subtle', 'uv · vec2f　time · 秒' + (op.input ? '　color · 输入 RGBA' : '')),
      codeField(code, () => (op.input ? ['color'] : [])),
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
    p.append(
      field(
        '渐变模式',
        dropdown({ linear: '线性', radial: '径向', conic: '角向' }, op.mode, (v) =>
          send('mode', v),
        ),
      ),
    );
    for (const [key, [name]] of Object.entries(graph.fields))
      valueField(key, name, n.input_defaults[key].value, true);
    p.append(el('span', 'subtle', '勾选「公开」后，可以在 BAE 效果控件中调节该参数。'));
  }
  if (Object.hasOwn(op, 'value'))
    valueField('value', op.kind === 'color' ? '颜色 / α' : '数值', op.value);
  if (op.kind === 'uv_mapping')
    for (const [key, v] of Object.entries(graph.mapping))
      valueField(
        key,
        { translation: '平移', rotation: '旋转 °', scale: '缩放', pivot: '中心' }[key],
        n.input_defaults?.[key]?.value ?? v,
      );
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
          { ...(op.kind === 'math' ? { float: 'Float' } : {}), vec2: 'Vec2', vec3: 'Vec3' },
          op.value_type,
          (v) => send('value_type', v),
        ),
      ),
    );
  if (!['gradient', 'uv_mapping'].includes(op.kind)) {
    const { inputs, outputs } = app.ports(op);
    for (const [port, type] of inputs) {
      const c = g.connections.find((c) => c.to.node === n.id && c.to.port === port);
      p.append(
        field(
          port,
          c
            ? button(c.from.node + ' ×', () => action('node_disconnect', { to: c.to }))
            : el('small', '', type + ' · 未连接'),
        ),
      );
    }
    if (outputs.length)
      p.append(field('输出类型', el('small', '', outputs.map((o) => o[1]).join(', '))));
  }
}
export function picker(title, items) {
  const d = $('picker'),
    input = d.querySelector('input'),
    list = d.querySelector('.list');
  d.querySelector('strong').textContent = title;
  input.value = '';
  input.placeholder = '搜索' + title + '…';
  input.oninput = () => {
    list.replaceChildren();
    for (const [name, desc, fn] of items) {
      if (!(name + ' ' + desc).toLowerCase().includes(input.value.toLowerCase())) continue;
      const b = button(name, () => {
        d.close();
        fn();
      });
      b.append(el('small', '', desc));
      list.append(b);
    }
    if (!list.children.length) list.append(el('p', 'subtle', '没有匹配项'));
  };
  input.oninput();
  d.showModal();
  input.focus();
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
export function connection(count) {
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
      `示例指令　打开 ${location.origin + location.pathname}，用 list_webmcp_tools 查看工具，再用 execute_webmcp_tool 将暮光渐变的起始色改成青色。`,
    ),
    el('p', '', '工具注册状态不代表已有 AI 连接。请仅向信任的客户端开放浏览器操作权限。'),
  );
}
