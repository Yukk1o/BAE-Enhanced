import { $, icon } from './board.mjs';
import { title, visible } from './graph.mjs';
import { prepareFrames } from './preview-frames.mjs';
import { animated, duration } from './camera.mjs';
import { cameraControls, sampleCamera } from './camera-controls.mjs';
import { fill } from './fields.mjs';
import { objectPreview } from './field-preview.mjs';

export function monitor(app, notify, { renderer, initialMessage }) {
  const canvas = $('preview'),
    output = $('preview-port'),
    scale = $('preview-scale');
  const panel = canvas.closest('.monitor'),
    play = $('play'),
    seek = $('seek');
  const empty = $('empty'),
    status = $('preview-state');
  const noNodes = () => document.documentElement.lang.startsWith('en')
    ? 'Add a node to begin' : '添加节点以开始搭图';
  let gpu,
    selected,
    edit,
    current,
    finalFrame,
    hasFrame = false,
    previewVisible = true,
    wideFolded = false;
  let sequence = 0,
    busy = false,
    queued = 0,
    playing = false,
    tickId,
    stamp,
    elapsed;
  let failure = initialMessage ?? '当前运行时不提供本地预览';
  const camera = cameraControls(app, stop, paint, notify);
  const objects = $('object-preview');
  let drawObjects;
  function timeline() {
    const length = duration(app.current.camera);
    seek.max = length;
    seek.step = length === 6 ? 1 / 24 : 0.01;
  }
  function transport() {
    const lens = app.current.camera;
    timeline();
    const moving = current?.usesCamera && animated(lens);
    play.disabled = !(current?.timed || moving);
    if (play.disabled) stop();
    camera.enable(current?.usesCamera && lens);
  }
  function cameraChanged() {
    camera.cancel();
    stop();
    transport();
    paint();
  }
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
    camera.enable(false);
    play.disabled = true;
    hint(message, true);
  }
  function paint() {
    const seconds = camera.time(),
      divisor = Number(scale.value);
    $('time').textContent = seconds.toFixed(2) + ' s';
    fill(seek);
    const lens = camera.sample();
    if (!gpu) return;
    if (finalFrame && $('mini')) gpu.draw(finalFrame, seconds, 4, $('mini'), lens);
    if (!current) return;
    const draftCanvas = $('draft-preview');
    if (draftCanvas) gpu.draw(current, seconds, 4, draftCanvas, lens);
    if (!previewVisible) return;
    gpu.draw(current, seconds, divisor, canvas, lens);
    canvas.classList.remove('awaiting-frame');
    if (current.objects) {
      drawObjects ??= objectPreview();
      drawObjects(canvas, objects);
    }
    objects.hidden = !current.objects;
    hasFrame = true;
    $('resolution').textContent = current.objects ? '50 个实例 · 仅预览' : `${canvas.width} × ${canvas.height}`;
  }
  function tick(now) {
    if (!playing) return;
    elapsed = (elapsed + Math.max(0, Math.min(now - stamp, 250)) / 1000) % Number(seek.max);
    stamp = now;
    // Accumulate unrounded time, then sample whole frames. Never feed a
    // rounded playhead back into the clock on slower or faster displays.
    const fps = duration(app.current.camera) === 6 ? 24 : 30;
    const next = Math.floor(elapsed * fps) / fps;
    if (Math.abs(next - camera.time()) > 0.005) {
      seek.value = next;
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
    const samples = document.createElement('optgroup');
    samples.label = '实例预览 · 仅监视器';
    for (const n of visible(app.current.graph)) {
      for (const [key, type] of ports(n)) {
        const caption =
          n.display_name || (n.operation.kind === 'wgsl' ? 'WGSL' : title(n.operation));
        const option = new Option(`${caption} · ${key}  (${n.id})`, JSON.stringify([n.id, key]));
        option.title = `${n.id}.${key} · ${type}`;
        output.add(option);
        if (type === 'float') {
          const sample = new Option(`实例 · ${caption} · ${key} (${n.id})`, 'objects:' + option.value);
          sample.title = '在 50 个对象中心采样，改变大小、颜色、朝向和透明度。不会写入导出图。';
          samples.append(sample);
        }
      }
    }
    if (samples.children.length) output.add(samples);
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
    return output.value ? JSON.parse(output.value.replace(/^objects:/, '')) : [];
  }
  // Coalesce a burst of slider events or keystrokes. A completed older shader
  // must never overwrite a newer draft, even if that newer draft failed.
  async function compile() {
    queued = 0;
    if (!app.current.graph.nodes.length) return hint(noNodes());
    if (!gpu) return hint(failure);
    const ticket = sequence;
    busy = true;
    try {
      if (!previewVisible && !$('draft-preview')) {
        current = undefined;
        finalFrame = undefined;
        camera.enable(false);
        const mini = $('mini');
        if (mini) {
          const frame = await gpu.prepare(app.preview([], edit));
          if (ticket === sequence) {
            finalFrame = frame;
            gpu.draw(frame, camera.time(), 4, mini, camera.sample());
          }
        }
        return;
      }
      if (edit?.error) throw Error(edit.error);
      const port = target();
      const { branch, final } = await prepareFrames(app, gpu, port, edit, !!$('mini'));
      if (ticket !== sequence) return;
      finalFrame = final;
      if (branch.status === 'rejected') {
        report(branch.reason.message);
        paint();
        return;
      }
      current = { ...branch.value, objects: !edit && output.value.startsWith('objects:') };
      transport();
      paint();
      const note = [];
      if (current.sampled) note.push('示例输入');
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
        output.value.replace(/^objects:/, '') === JSON.stringify(pair) && previewVisible,
      );
    }
  }
  function schedule() {
    sequence++;
    if (!busy && !queued) queued = requestAnimationFrame(compile);
  }
  function pin(node, key) {
    const value = JSON.stringify([node, key]);
    output.value = output.value === value && previewVisible ? '' : value;
    if (matchMedia('(max-width: 639px)').matches) $('show-preview').click();
    else if (wideFolded) $('fold-preview').click();
    highlight();
    schedule();
  }
  function refresh(mode, id) {
    camera.cancel();
    camera.enable(false);
    timeline();
    const fresh = mode === 'new';
    const replaced = fresh || mode === 'load';
    const emptyGraph = !app.current.graph.nodes.length;
    if (fresh || (mode === 'load' && app.current.camera)) seek.value = 0;
    selected = id;
    edit = undefined;
    if (replaced || emptyGraph) {
      stop();
      play.disabled = true;
      hasFrame = false,
    previewVisible = true,
    wideFolded = false;
      canvas.classList.add('awaiting-frame');
      objects.hidden = true;
      current = undefined;
      finalFrame = undefined;
      $('resolution').textContent = '—';
      paint();
      hint(emptyGraph ? noNodes() : '正在编译预览…');
    }
    options(replaced || emptyGraph);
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
    if (!app.current.graph.nodes.length) hint(noNodes());
    else report(message);
  }
  const ready = renderer?.(canvas, disconnected)
    .then((r) => {
      gpu = r;
      schedule();
    })
    .catch((e) => disconnected(e.message));
  // A snapshot uses the requested committed branch in a separate surface. It
  // cannot return stale pixels from a previous revision or a transient edit.
  async function snapshot(seconds = camera.time(), port, divisor = 1, previewer = app) {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 10)
      throw Error('时间须在 0 到 10 秒之间');
    if (![1, 2, 4].includes(divisor)) throw Error('分辨率分母须为 1、2 或 4');
    if (port !== undefined && (typeof port?.node !== 'string' || typeof port?.port !== 'string'))
      throw Error('请提供节点和输出端口');
    const revision = app.status().revision;
    const source = previewer.preview(port ? [port.node, port.port] : []);
    const lens = sampleCamera(app.current.camera, seconds);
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
      ...(frame.usesCamera ? { camera: lens.pose } : {}),
      png: gpu.thumbnail(frame, seconds, divisor, lens),
    };
  }
  play.disabled = true;
  play.onclick = () => {
    camera.flush();
    if (play.disabled) return;
    if (playing) return stop();
    playing = true;
    elapsed = camera.time();
    stamp = performance.now();
    play.innerHTML = icon('pause');
    tickId = requestAnimationFrame(tick);
  };
  seek.oninput = () => {
    camera.flush();
    stop();
    paint();
  };
  output.onchange = () => {
    highlight();
    schedule();
  };
  scale.onchange = schedule;
  function foldPreview(folded) {
    panel.classList.toggle('folded', folded);
    $('fold-preview').setAttribute('aria-expanded', String(!folded));
  }
  $('fold-preview').onclick = () => {
    wideFolded = !wideFolded;
    foldPreview(wideFolded);
  };
  resize(panel);
  return {
    refresh,
    select,
    setNarrowPreview(active) { foldPreview(!active && wideFolded); },
    setPreviewVisible(visible) {
      if (previewVisible === visible) return;
      previewVisible = visible;
      if (!visible) {
        stop();
        hasFrame = false;
        current = undefined;
        canvas.classList.add('awaiting-frame');
        objects.hidden = true;
        $('resolution').textContent = '—';
        hint(app.current.graph.nodes.length ? '正在编译预览…' : noNodes());
      }
      highlight();
      schedule();
    },
    draft,
    snapshot,
    pin,
    camera,
    cameraChanged,
    editing: () => !!edit || camera.editing(),
  };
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
