// Straight components stay authoritative. Only the chip and HSV handles are clamped.
const unit = (n) => Math.max(0, Math.min(1, n));
export const cssColor = ([r, g, b, a]) =>
  `rgb(${[r, g, b].map((n) => unit(n) * 255).join(' ')} / ${unit(a)})`;
export const hex = (rgba) =>
  '#' + rgba.slice(0, 3).map((n) => Math.round(unit(n) * 255).toString(16).padStart(2, '0')).join('');

function hsv(rgb, previousHue = 0) {
  const [r, g, b] = rgb.map(unit);
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  if (!d) return [previousHue, 0, v];
  const h = v === r ? (g - b) / d : v === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return [((h + 6) % 6) * 60, d / v, v];
}

function rgb([h, s, v]) {
  return [5, 3, 1].map((offset) => {
    const k = (offset + h / 60) % 6;
    return v * (1 - s * unit(Math.min(k, 4 - k)));
  });
}

let cancel;
export function cancelColor() {
  cancel?.();
}

export function colorButton(editor, draft, id, key, name, value, { select, commit } = {}) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'color-chip';
  chip.title = name;
  chip.setAttribute('aria-label', name);
  chip.setAttribute('aria-haspopup', 'dialog');
  const graph = editor.current.graph;
  function paint(color) {
    chip.title = `${name} · ${hex(color).toUpperCase()} · ${+(color[3] * 100).toFixed(2)}%`;
    chip.style.setProperty('--ink', cssColor(color));
    chip.dispatchEvent(new Event('input'));
  }
  paint(value);
  chip.onclick = () => {
    cancelColor();
    select?.(id);
    if (!chip.isConnected || editor.current.graph !== graph) return;
    const revision = editor.status().revision;
    const dialog = document.createElement('dialog');
    dialog.className = 'color-editor';
    dialog.setAttribute('aria-label', name);
    dialog.innerHTML = `
      <header><strong></strong><button type="button" aria-label="取消">×</button></header>
      <div class="color-compare"><label>原色<i class="color-chip"></i></label>
        <label>当前<i class="color-chip"></i></label></div>
      <div class="sv" tabindex="0" role="group" aria-label="饱和度和明度，按方向键调节"><i></i></div>
      <label>色相<input type="range" class="hue" min="0" max="360" step="any"></label>
      <label>透明度<input type="range" class="opacity" min="0" max="1" step="any"></label>
      <div class="channels"></div>
      <label>HEX<input type="text" spellcheck="false" aria-label="HEX" placeholder="#RRGGBB"></label>
      <div class="color-actions"><button>取消</button><button class="primary">确定</button></div>`;
    const get = (s) => dialog.querySelector(s);
    get('strong').textContent = name;
    const [original, current] = dialog.querySelectorAll('.color-chip');
    const field = get('.sv'), hue = get('.hue'), alpha = get('.opacity');
    const code = get('[type=text]'), ok = get('.primary');
    const rgba = value.slice();
    let model = hsv(rgba);
    const valid = () => dialog.open && chip.isConnected && editor.current.graph === graph &&
      editor.status().revision === revision;
    function close() {
      if (cancel !== close) return;
      cancel = undefined;
      window.removeEventListener('resize', position);
      dialog.close();
      dialog.remove();
      paint(value);
      draft();
    }
    cancel = close;
    dialog.oncancel = (e) => { e.preventDefault(); close(); };
    dialog.onclose = close;
    get('header button').onclick = get('.color-actions button').onclick = close;
    ok.onclick = () => {
      if (!valid() || ok.disabled) return close();
      if (rgba.every((n, i) => n === value[i])) return close();
      try {
        if (commit) {
          commit(rgba.slice());
          value = rgba.slice();
        } else editor.apply('node_set', { id, key, value: rgba.slice() });
        close();
      } catch (e) {
        code.setCustomValidity(e.message);
        code.reportValidity();
      }
    };
    const fields = [...'RGBA'].map((letter, index) => {
      const label = document.createElement('label'), input = document.createElement('input');
      input.type = 'number';
      input.step = 'any';
      input.min = '-10000000';
      input.max = '10000000';
      input.required = true;
      label.append(letter, input);
      get('.channels').append(label);
      input.oninput = () => {
        code.setCustomValidity('');
        if (!input.validity.valid) {
          ok.disabled = true;
          return;
        }
        rgba[index] = input.valueAsNumber;
        if (index !== 3) model = hsv(rgba, model[0]);
        update('numbers');
      };
      return input;
    });
    code.pattern = '#[a-fA-F0-9]{6}';
    code.required = true;
    code.oninput = () => {
      code.setCustomValidity('');
      ok.disabled = !code.validity.valid;
      if (ok.disabled) return;
      if (code.value.toLowerCase() !== hex(rgba)) {
        for (let i = 0; i < 3; i++) rgba[i] = parseInt(code.value.slice(1 + 2*i, 3 + 2*i), 16) / 255;
        model = hsv(rgba, model[0]);
      }
      update('hex');
    };
    function update(from) {
      if (!valid()) return close();
      code.setCustomValidity('');
      if (from !== 'numbers') fields.forEach((f, i) => { f.value = rgba[i]; });
      if (from !== 'hex') code.value = hex(rgba);
      ok.disabled = fields.some((f) => !f.validity.valid) || !code.validity.valid;
      hue.value = model[0];
      alpha.value = unit(rgba[3]);
      alpha.style.setProperty('--opaque', cssColor([...rgba.slice(0, 3), 1]));
      field.style.backgroundColor = `hsl(${model[0]} 100% 50%)`;
      field.firstChild.style.left = `${model[1] * 100}%`;
      field.firstChild.style.top = `${(1 - model[2]) * 100}%`;
      current.style.setProperty('--ink', cssColor(rgba));
      if (from) {
        paint(rgba);
        draft({ id, key, value: rgba.slice() });
      }
    }
    function fromHSV() {
      rgba.splice(0, 3, ...rgb(model));
      update('picker');
    }
    hue.oninput = () => { model[0] = hue.valueAsNumber; fromHSV(); };
    alpha.oninput = () => { rgba[3] = alpha.valueAsNumber; update('alpha'); };
    function move(e) {
      if (!field.hasPointerCapture(e.pointerId)) return;
      const r = field.getBoundingClientRect();
      model[1] = unit((e.clientX - r.left) / r.width);
      model[2] = unit(1 - (e.clientY - r.top) / r.height);
      fromHSV();
    }
    field.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      field.setPointerCapture(e.pointerId);
      move(e);
    };
    field.onpointermove = move;
    field.onkeydown = (e) => {
      if (!e.key.startsWith('Arrow')) return;
      e.preventDefault();
      model[1] = unit(model[1] + (e.key === 'ArrowRight' ? .01 : e.key === 'ArrowLeft' ? -.01 : 0));
      model[2] = unit(model[2] + (e.key === 'ArrowUp' ? .01 : e.key === 'ArrowDown' ? -.01 : 0));
      fromHSV();
    };
    original.style.setProperty('--ink', cssColor(value));
    function position() {
      const r = chip.getBoundingClientRect();
      const { width, height } = dialog.getBoundingClientRect();
      const x = r.right + 6 + width <= innerWidth - 10 ? r.right + 6 :
        r.left >= width + 16 ? r.left - width - 6 : r.left;
      const y = r.bottom + 6 + height <= innerHeight - 10 ? r.bottom + 6 :
        r.top >= height + 16 ? r.top - height - 6 : r.top;
      dialog.style.left = `${Math.max(10, Math.min(x, innerWidth - width - 10))}px`;
      dialog.style.top = `${Math.max(10, Math.min(y, innerHeight - height - 10))}px`;
    }
    document.body.append(dialog);
    dialog.showModal();
    update();
    position();
    window.addEventListener('resize', position);
  };
  return chip;
}
