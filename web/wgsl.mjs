import { el, typeMark } from './board.mjs';
import { colorButton } from './node-color.mjs';
import { extractControl, literalSelection } from './wgsl-edit.mjs';

const functions =
  'vec2f vec3f vec4f mat4x4f transpose sin cos abs fract floor ceil sqrt saturate exp sign round length normalize dot distance min max pow step atan2 mix clamp smoothstep'.split(
    ' ',
  );
const types = ['float', 'vec2', 'vec3', 'color', 'mat4'];
const labels = { slider: '滑块', angle: '角度', checkbox: '复选框', popup: '下拉菜单' };
const samples = { float: 1, vec2: [0, 0], vec3: [0, 0, 0], color: [1, 1, 1, 1] };

// The dialog path updates its draft. The standalone legacy editor commits
// only after the user names the new control and explicitly accepts it.
export function extraction(code, output, read, accept, standalone = false) {
  const group = el('div', 'extract'),
    form = el('div', 'extract-form'),
    error = el('small', 'invalid'),
    open = button('提取为控件', start);
  open.title = '在代码中选中数值、向量或颜色，然后提取为 BAE 的效果控件';
  group.append(open, form, error);
  function close() {
    open.hidden = false;
    error.textContent = '';
    form.replaceChildren();
  }
  code.addEventListener('input', close);
  function start() {
    close();
    try {
      const selected = literalSelection(code.value, code.selectionStart, code.selectionEnd);
      const original = code.value;
      const param = el('input'),
        name = el('input');
      param.maxLength = 48;
      param.placeholder = '例如 strength';
      name.placeholder = '例如 强度';
      const confirm = button(standalone ? '提取并应用' : '添加到草稿', () => {
        try {
          if (original !== code.value) throw Error('代码已变化，请重新选择');
          const key = param.value.trim();
          const op = extractControl(read(), {
            ...selected,
            output,
            key,
            name: name.value.trim() || key,
          });
          accept(op);
          close();
        } catch (e) {
          error.textContent = e.message;
        }
      });
      confirm.className = 'primary';
      open.hidden = true;
      const label = { float: '滑块', vec2: '二维点', vec3: '三维点', color: '颜色' }[selected.type];
      const actions = el('div', 'edit-actions');
      actions.append(button('取消提取', close), confirm);
      form.append(
        el('code', '', label + ' · ' + selected.literal),
        field('输入键名', param),
        field('显示名称', name),
        actions,
      );
      form.onkeydown = (e) => {
        if (!e.isComposing && (e.key === 'Escape' || e.key === 'Enter')) {
          e.stopPropagation();
          e.preventDefault();
          if (e.key === 'Escape') close();
          else confirm.click();
        }
      };
      param.focus();
    } catch (e) {
      error.textContent = e.message;
    }
  }
  return group;
}
function button(title, click) {
  const b = el('button', '', title);
  b.onclick = click;
  return b;
}
function field(label, control) {
  const l = el('label', 'port-field');
  l.append(label, control);
  return l;
}
function text(value, update, number = false) {
  const t = el('input');
  t.value = value ?? '';
  if (number) {
    t.type = 'number';
    t.step = 'any';
  }
  t.oninput = () => update(number ? t.valueAsNumber : t.value);
  return t;
}
function select(options, value, update) {
  const s = el('select');
  for (const [key, title] of Object.entries(options))
    s.add(new Option(title, key, false, value === key));
  s.onchange = () => update(s.value);
  return s;
}
function toggle(title, value, update) {
  const c = el('input');
  c.type = 'checkbox';
  c.checked = value;
  c.onchange = () => update(c.checked);
  return field(title, c);
}
// Mirror the native textarea. Highlighted text never becomes HTML or changes the selection.
export function codeField(t, keys) {
  const box = el('div', 'wgsl-code'),
    mirror = el('div', 'wgsl-mirror'),
    hints = el('div', 'wgsl-hints');
  mirror.setAttribute('aria-hidden', 'true');
  t.autocomplete = 'off';
  t.spellcheck = false;
  const sync = () => {
    mirror.scrollTop = t.scrollTop;
    mirror.scrollLeft = t.scrollLeft;
  };
  function paint() {
    const names = ['uv', 'time', ...keys()];
    mirror.replaceChildren();
    for (const token of t.value.match(
      /[A-Za-z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?f?|[^\w]/g,
    ) ?? []) {
      const cls = names.includes(token)
        ? 'var'
        : functions.includes(token)
          ? 'func'
          : /^[.\d]/.test(token)
            ? 'num'
            : '';
      mirror.append(cls ? el('span', cls, token) : document.createTextNode(token));
    }
    mirror.append('\u200b');
    sync();
  }
  let active = 0,
    items = [];
  function complete() {
    hints.replaceChildren();
    items = [];
    active = 0;
    const end = t.selectionStart,
      prefix = t.value.slice(0, end).match(/[a-zA-Z_]\w*$/)?.[0];
    if (
      document.activeElement !== t ||
      !prefix ||
      end !== t.selectionEnd ||
      /\w/.test(t.value[end] ?? '')
    )
      return;
    items = [...new Set([...keys(), 'uv', 'time', ...functions])]
      .filter((x) => x !== prefix && x.startsWith(prefix))
      .slice(0, 5);
    for (const word of items) {
      const b = button(word, () => {
        const parens = functions.includes(word) && !keys().includes(word) && t.value[end] !== '(';
        t.setRangeText(word + (parens ? '()' : ''), end - prefix.length, end, 'end');
        if (parens) t.setSelectionRange(t.selectionEnd - 1, t.selectionEnd - 1);
        t.focus();
        t.dispatchEvent(new Event('input', { bubbles: true }));
      });
      b.onmousedown = (e) => e.preventDefault();
      hints.append(b);
    }
    hints.firstChild?.classList.add('current');
  }
  t.addEventListener('keydown', (e) => {
    if (!items.length) return;
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      hints.children[active]?.click();
    }
    if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      hints.children[active].classList.remove('current');
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      hints.children[active].classList.add('current');
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      items = [];
      hints.replaceChildren();
    }
  });
  t.addEventListener('input', () => {
    paint();
    complete();
  });
  t.addEventListener('click', complete);
  t.onblur = () => {
    items = [];
    hints.replaceChildren();
  };
  t.onscroll = sync;
  box.append(mirror, t, hints);
  paint();
  return box;
}
export function locate(error, outputs, codes, show) {
  const m = error.match(/(?:output '([^']+)': )?(\d+):(\d+): /);
  if (!m) return;
  const t = codes[m[1] ? outputs.findIndex((o) => o.key === m[1]) : 0];
  if (!t) return;
  show?.(codes.indexOf(t));
  const start =
    t.value
      .split('\n')
      .slice(0, Number(m[2]) - 1)
      .reduce((s, line) => s + line.length + 1, 0) +
    Number(m[3]) -
    1;
  t.focus();
  t.setSelectionRange(start, start + (t.value.slice(start).match(/^\w+/)?.[0].length || 1));
}

// Show the same live result inside modal editors, including on narrow screens.
// Closing without Apply discards the monitor overlay and the editor draft.
export function watchDraft(body, app, node, draft, read) {
  const revision = app.status().revision;
  const panel = el('div', 'draft-monitor'),
    canvas = el('canvas'),
    label = el('div');
  canvas.id = 'draft-preview';
  canvas.width = 240;
  canvas.height = 135;
  const message = el('small', 'subtle'),
    output = el('select');
  output.setAttribute('aria-label', '草稿输出');
  message.id = 'draft-status';
  label.append(output, message);
  panel.append(canvas, label);
  body.prepend(panel);
  const dialog = body.closest('dialog');
  const controller = new AbortController();
  function update() {
    if (!dialog.open || app.status().revision !== revision) return;
    try {
      const { inputs, outputs } = read();
      if (!Array.isArray(inputs) || !Array.isArray(outputs))
        throw Error('请提供 inputs 和 outputs 数组');
      const previous = output.value;
      output.replaceChildren(new Option('当前预览', ''));
      for (const p of outputs) output.add(new Option(`${p.key} · ${p.type}`, p.key));
      output.value = previous;
      if (output.selectedIndex < 0) output.selectedIndex = 0;
      draft({ id: node.id, operation: { kind: 'wgsl', inputs, outputs }, output: output.value });
    } catch (e) {
      draft({ error: e.message });
    }
  }
  for (const event of ['input', 'change', 'click']) {
    body.addEventListener(
      event,
      (e) => {
        if (event === 'click' && !e.target.closest('button')) return;
        queueMicrotask(update);
      },
      { signal: controller.signal },
    );
  }
  dialog.addEventListener(
    'close',
    () => {
      controller.abort();
      panel.remove();
      draft();
    },
    { once: true },
  );
  update();
  return update;
}

export function portsDialog(body, app, node, draft) {
  const revision = app.status().revision;
  const { inputs = [], outputs } = structuredClone(node.operation);
  const list = el('div', 'ports-list'),
    footer = el('div', 'ports-footer'),
    msg = el('span', 'subtle', '接线端口需要保留键名和类型'),
    apply = button('应用更改', commit);
  apply.className = 'primary';
  footer.append(msg, apply);
  body.append(list, footer);
  const wires = app.current.graph.connections;
  let codes = [], colorDraft;
  function commit() {
    try {
      if (revision !== app.status().revision) throw Error('节点图已更改，请重新打开。');
      for (const t of list.querySelectorAll('input[type=number]'))
        if (!Number.isFinite(t.valueAsNumber)) {
          t.focus();
          throw Error('请填写有效的数值');
        }
      app.apply('wgsl_set', { id: node.id, inputs, outputs });
      body.closest('dialog').close();
    } catch (e) {
      msg.textContent = e.message;
      msg.className = 'invalid';
      locate(e.message, outputs, codes);
    }
  }
  function inputSettings(container, p) {
    const settings = el('div', 'port-settings');
    container.append(settings);
    if (p.type === 'mat4') {
      settings.append('矩阵输入须接线，可连接合成摄影机或 WGSL 的 mat4 输出');
      return;
    }
    settings.append(
      toggle('必须接线', p.default == null, (required) => {
        if (required) {
          for (const k of ['control', 'range', 'choices', 'default', 'expose']) delete p[k];
        } else p.default = structuredClone(samples[p.type]);
        render();
      }),
    );
    if (p.default == null) return;
    settings.append(toggle('公开控件', p.expose !== false, (v) => (p.expose = v)));
    if (p.type === 'float')
      settings.append(
        field(
          '控件',
          select(labels, p.control ?? 'slider', (v) => {
            p.control = v;
            delete p.choices;
            delete p.range;
            if (v === 'checkbox') p.default = 0;
            if (v === 'popup') {
              p.choices = ['A', 'B'];
              p.default = 1;
            }
            render();
          }),
        ),
      );
    const values = el('div', 'port-values');
    container.append(values);
    if (p.control === 'checkbox')
      values.append(toggle('默认勾选', !!p.default, (v) => (p.default = Number(v))));
    else if (p.control === 'popup') {
      const choices = el('textarea');
      choices.rows = 2;
      choices.value = p.choices.join('\n');
      choices.oninput = () => {
        p.choices = choices.value.split('\n');
      };
      values.append(
        field('选项 · 每行一项', choices),
        field(
          '默认序号 · 从 1 开始',
          text(p.default, (v) => (p.default = v), true),
        ),
      );
    } else if (p.type === 'float') {
      values.append(
        field(
          p.control === 'angle' ? '默认角度 °' : '默认值',
          text(p.default, (v) => (p.default = v), true),
        ),
      );
      if (!p.control || p.control === 'slider') {
        const extent = Math.max(1, Math.abs(p.default) * 2),
          range = p.range ?? [-extent, extent];
        range.forEach((x, j) =>
          values.append(
            field(
              ['最小值', '最大值'][j],
              text(
                x,
                (v) => {
                  range[j] = v;
                  p.range = range;
                },
                true,
              ),
            ),
          ),
        );
      }
    } else if (p.type === 'color') {
      const preview = (edit) => {
        colorDraft = edit && { port: p, value: edit.value };
        updatePreview();
      };
      const chip = colorButton(app, preview, node.id, p.key, p.name || p.key, p.default, {
        commit(value) {
          p.default = value;
          list.oninput();
        },
      });
      values.append(field('默认颜色', chip));
    } else
      p.default.forEach((x, j) =>
        values.append(
          field(
            'XYZ'[j],
            text(x, (v) => (p.default[j] = v), true),
          ),
        ),
      );
  }
  function section(ports, isInput) {
    const title = isInput ? '输入' : '输出',
      head = el('div', 'ports-head');
    const add = button('+ 添加' + title, () => {
      let i = 1;
      const base = isInput ? 'input' : 'out';
      while (ports.some((p) => p.key === base + i)) i++;
      ports.push({
        key: base + i,
        type: 'float',
        ...(isInput ? { default: 1 } : { expression: '0.0' }),
      });
      render();
      const key =
        body.querySelectorAll('[data-portkey]')[
          isInput ? inputs.length - 1 : inputs.length + outputs.length - 1
        ];
      key.focus();
      key.select();
    });
    add.disabled = ports.length >= (isInput ? 32 : 16);
    head.append(el('strong', '', title + ' · ' + ports.length), add);
    list.append(head);
    ports.forEach((p, i) => {
      const row = el('div', 'port-spec'),
        line = el('div', 'port-line'),
        key = text(p.key, (v) => (p.key = v));
      key.dataset.portkey = p.key;
      const linked = wires.some((c) => {
        const e = isInput ? c.to : c.from;
        return e.node === node.id && e.port === p.key;
      });
      const ty = select(Object.fromEntries(types.map((k) => [k, k])), p.type, (v) => {
        p.type = v;
        if (isInput) {
          if (p.default != null) p.default = structuredClone(samples[v]);
          if (v === 'mat4') {
            delete p.default;
            delete p.expose;
            delete p.id;
          }
          for (const k of ['control', 'choices', 'range']) delete p[k];
        }
        render();
      });
      const del = button('×', () => {
        ports.splice(i, 1);
        render();
      });
      del.title = '移除' + title + ' ' + p.key;
      del.setAttribute('aria-label', del.title);
      key.disabled = ty.disabled = linked;
      del.disabled = linked || (!isInput && ports.length === 1);
      const caption = el('span', 'port-caption', linked ? '键名 · 已连接' : '键名');
      caption.prepend(typeMark(p.type));
      line.append(field(caption, key), field('类型', ty));
      if (isInput)
        line.append(
          field(
            '显示名称',
            text(p.name, (v) => {
              if (v) p.name = v;
              else delete p.name;
            }),
          ),
        );
      line.append(del);
      row.append(line);
      list.append(row);
      if (isInput) inputSettings(row, p);
      else {
        const t = el('textarea');
        t.value = p.expression;
        t.rows = 3;
        t.maxLength = 2048;
        t.setAttribute('aria-label', p.key + ' 表达式');
        t.oninput = () => (p.expression = t.value);
        codes.push(t);
        row.append(codeField(t, () => inputs.map((i) => i.key)));
      }
    });
  }
  function render() {
    list.replaceChildren();
    codes = [];
    section(inputs, true);
    section(outputs, false);
  }
  list.oninput = () => {
    msg.className = 'subtle';
    msg.textContent = '更改尚未应用';
  };
  body.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      commit();
    }
  };
  render();
  const updatePreview = watchDraft(body, app, node, draft, () => ({
    inputs: colorDraft
      ? inputs.map((p) => p === colorDraft.port ? { ...p, default: colorDraft.value } : p)
      : inputs,
    outputs,
  }));
}
