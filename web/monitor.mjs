import { $, icon } from './board.mjs';
import { title, visible } from './graph.mjs';
import { renderer } from './preview.mjs';

export function monitor(app) {
  const canvas = $('preview'),
    output = $('preview-port'),
    scale = $('preview-scale');
  const panel = canvas.closest('.monitor'),
    play = $('play'),
    seek = $('seek');
  const empty = $('empty'),
    status = $('preview-state');
  let gpu,
    selected,
    edit,
    current,
    finalFrame,
    hasFrame = false;
  let sequence = 0,
    busy = false,
    queued = 0,
    playing = false,
    tickId,
    stamp;
  let failure = '正在初始化 WebGPU…';
  function hint(text, error = false) {
    status.hidden = !text || !hasFrame;
    empty.hidden = hasFrame;
    status.textContent = error ? '显示上一帧有效画面' : text;
    status.title = text;
    status.classList.toggle('error', error);
    if (!hasFrame) empty.textContent = text;
    const draft = $('draft-status');
    if (draft) {
      draft.textContent = error ? text : text || '草稿预览';
      draft.classList.toggle('invalid', error);
    }
  }
  function stop() {
    playing = false;
    cancelAnimationFrame(tickId);
    play.innerHTML = icon('play');
  }
  function report(message) {
    stop();
    current = undefined;
    play.disabled = true;
    hint(message, true);
  }
  function paint() {
    const seconds = Number(seek.value),
      divisor = Number(scale.value);
    $('time').textContent = seconds.toFixed(2) + ' s';
    if (!gpu || !current) return;
    gpu.draw(current, seconds, divisor);
    if (finalFrame && $('mini')) gpu.draw(finalFrame, seconds, 4, $('mini'));
    if ($('draft-preview')) gpu.draw(current, seconds, 4, $('draft-preview'));
    hasFrame = true;
    $('resolution').textContent = `${canvas.width} × ${canvas.height}`;
  }
  function tick(now) {
    if (!playing) return;
    if (now - stamp >= 32) {
      seek.value = (Number(seek.value) + Math.min(now - stamp, 250) / 1000) % 10;
      stamp = now;
      paint();
    }
    tickId = requestAnimationFrame(tick);
  }
  function ports(n) {
    if (n.id === edit?.id && edit.operation?.outputs) {
      return edit.operation.outputs.map((o) => [o.key, o.type]);
    }
    return app.ports(n.operation).outputs;
  }
  function options(reset = false) {
    const previous = reset ? '' : output.value;
    output.replaceChildren(new Option('最终输出', ''), new Option('跟随选择', 'follow'));
    for (const n of visible(app.current.graph)) {
      for (const [key, type] of ports(n)) {
        const caption =
          n.display_name || (n.operation.kind === 'wgsl' ? 'WGSL' : title(n.operation));
        const option = new Option(`${caption} · ${key}  (${n.id})`, JSON.stringify([n.id, key]));
        option.title = `${n.id}.${key} · ${type}`;
        output.add(option);
      }
    }
    output.value = previous;
    if (output.selectedIndex < 0) output.selectedIndex = 0;
  }
  function target() {
    if (edit?.output) return [edit.id, edit.output];
    if (output.value === 'follow') {
      const n = app.current.graph.nodes.find((n) => n.id === selected);
      const key = n && ports(n)[0]?.[0];
      return key ? [selected, key] : [];
    }
    return output.value ? JSON.parse(output.value) : [];
  }
  // Coalesce a burst of slider events or keystrokes. A completed older shader
  // must never overwrite a newer draft, even if that newer draft failed.
  async function compile() {
    queued = 0;
    if (!gpu) return hint(failure);
    const ticket = sequence;
    busy = true;
    try {
      if (panel.classList.contains('folded') && !$('draft-preview')) {
        const mini = $('mini');
        if (mini) {
          const frame = await gpu.prepare(app.preview([], edit));
          if (ticket === sequence) gpu.draw(frame, Number(seek.value), 4, mini);
        }
        return;
      }
      if (edit?.error) throw Error(edit.error);
      const port = target();
      const next = await gpu.prepare(app.preview(port, edit));
      if (ticket !== sequence) return;
      let final = next;
      // The thumbnail on Color Output always represents the actual sink.
      if (port.length) {
        try {
          final = await gpu.prepare(app.preview([], edit));
        } catch {
          final = undefined;
        }
      }
      if (ticket !== sequence) return;
      current = next;
      finalFrame = final;
      if (!next.timed) stop();
      play.disabled = !next.timed;
      paint();
      const note = [];
      if (next.sampled) note.push('示例输入');
      if (output.value === 'follow' && port.length) note.push(port.join('.'));
      if (edit) note.push('草稿');
      hint(note.join(' · '));
    } catch (e) {
      if (ticket === sequence) report(e.message);
    } finally {
      busy = false;
      if (ticket !== sequence) schedule();
    }
  }
  function highlight() {
    for (const btn of document.querySelectorAll('.port.out')) {
      const pair = [btn.closest('.node').dataset.id, btn.dataset.port];
      btn.classList.toggle(
        'pinned',
        output.value === JSON.stringify(pair) && !panel.classList.contains('folded'),
      );
    }
  }
  function schedule() {
    sequence++;
    if (!busy && !queued) queued = requestAnimationFrame(compile);
  }
  function pin(node, key) {
    const value = JSON.stringify([node, key]);
    output.value = output.value === value && !panel.classList.contains('folded') ? '' : value;
    if (panel.classList.contains('folded')) $('fold-preview').click();
    if (matchMedia('(max-width: 639px)').matches) $('show-preview').click();
    highlight();
    schedule();
  }
  function refresh(mode, id) {
    selected = id;
    edit = undefined;
    if (mode === 'load') {
      stop();
      hasFrame = false;
      current = undefined;
      hint('正在编译预览…');
    }
    options(mode === 'load');
    if (mode === 'create' && !output.value) output.value = 'follow';
    highlight();
    schedule();
  }
  function select(id) {
    selected = id;
    if (edit || output.value === 'follow') {
      edit = undefined;
      schedule();
    }
  }
  function draft(value) {
    edit = value;
    schedule();
  }
  function disconnected(message) {
    failure = message;
    gpu = undefined;
    sequence++;
    report(message);
  }
  const ready = renderer(canvas, disconnected)
    .then((r) => {
      gpu = r;
      schedule();
    })
    .catch((e) => disconnected(e.message));
  // MCP always uses the requested committed branch in a separate canvas. It
  // cannot return stale pixels from a previous revision or a transient edit.
  async function snapshot(seconds = Number(seek.value), port, divisor = 1) {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 10)
      throw Error('时间须在 0 到 10 秒之间');
    if (![1, 2, 4].includes(divisor)) throw Error('分辨率分母须为 1、2 或 4');
    if (port !== undefined && (typeof port?.node !== 'string' || typeof port?.port !== 'string'))
      throw Error('请提供节点和输出端口');
    const revision = app.status().revision;
    const source = app.preview(port ? [port.node, port.port] : []);
    await ready;
    if (!gpu) throw Error(failure);
    const frame = await gpu.prepare(source);
    if (app.status().revision !== revision) throw Error('当前图已变更');
    return {
      revision,
      seconds,
      output: port ?? null,
      divisor,
      sampled: frame.sampled,
      width: 960 / divisor,
      height: 540 / divisor,
      png: gpu.thumbnail(frame, seconds, divisor),
    };
  }
  play.disabled = true;
  play.onclick = () => {
    if (playing) return stop();
    playing = true;
    stamp = performance.now();
    play.innerHTML = icon('pause');
    tickId = requestAnimationFrame(tick);
  };
  seek.oninput = () => {
    stop();
    paint();
  };
  output.onchange = () => {
    highlight();
    schedule();
  };
  scale.onchange = schedule;
  $('fold-preview').onclick = () => {
    const folded = panel.classList.toggle('folded');
    $('fold-preview').setAttribute('aria-expanded', String(!folded));
    if (folded) stop();
    highlight();
    schedule();
  };
  resize(panel);
  return { refresh, select, draft, snapshot, pin };
}

function resize(panel) {
  const grip = $('resize-preview'),
    screen = $('screen');
  let start;
  function height(value) {
    const max = ((panel.clientWidth - 24) * 9) / 16;
    const h = Math.round(Math.max(64, Math.min(max, value)));
    panel.style.setProperty('--image-height', `${h}px`);
    grip.setAttribute('aria-valuenow', String(h));
  }
  grip.onpointerdown = (e) => {
    if (e.button !== 0) return;
    grip.setPointerCapture(e.pointerId);
    start = e.clientY - screen.clientHeight;
  };
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId)) height(e.clientY - start);
  };
  grip.ondblclick = () => panel.style.removeProperty('--image-height');
  grip.onkeydown = (e) => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'End') grip.ondblclick();
    else height(e.key === 'Home' ? 64 : screen.clientHeight + (e.key === 'ArrowUp' ? -12 : 12));
  };
}
