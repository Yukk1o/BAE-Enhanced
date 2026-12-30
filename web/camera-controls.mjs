import { $, el } from './board.mjs';
import {
  cameraAt,
  duration,
  focal,
  cameraKeys,
  modes,
  navigate,
  playhead,
  setPose,
  switchMode,
  toggleKey,
  uniforms,
  zoom,
} from './camera.mjs';

export function sampleCamera(camera, seconds) {
  if (!camera) return;
  const pose = cameraAt(camera, seconds);
  return { pose, rows: uniforms(pose), fps: duration(camera) === 6 ? 24 : 30 };
}

// Changing a camera is a web project edit. Never write a pose to the
// camera node: a real host supplies the view at the time of rendering.
export function cameraControls(app, stop, paint, notify) {
  const seek = $('seek'),
    canvas = $('preview');
  const committed = () => app.current.camera;
  const time = () => playhead(committed(), Number(seek.value));
  let panel, display, drag, wheelTimer, pending;
  function cancel() {
    clearTimeout(wheelTimer);
    pending = undefined;
    drag = undefined;
  }
  function reject(error) {
    cancel();
    paint();
    notify(error.message);
  }
  function commit(camera) {
    cancel();
    try {
      if (JSON.stringify(camera) !== JSON.stringify(committed()))
        app.apply('camera_set', { camera });
      else paint();
    } catch (e) {
      reject(e);
    }
  }
  function flush() {
    if (pending) commit(pending);
  }
  function preview(pose) {
    pending = setPose(committed(), time(), pose);
    paint();
  }
  function sample() {
    const camera = pending ?? committed();
    const frame = sampleCamera(camera, time());
    if (frame && panel?.isConnected) display(camera, frame.pose);
    return frame;
  }
  function mount(parent) {
    panel = el('div', 'camera-settings');
    const head = el('div', 'camera-head');
    const select = el('select');
    select.setAttribute('aria-label', '摄影机模式');
    for (const [key, title] of Object.entries(modes)) select.add(new Option(title, key));
    select.onchange = () => {
      stop();
      try {
        commit(switchMode(committed(), select.value, time()));
      } catch (e) {
        reject(e);
      }
    };
    const reset = el('button', '', '重置');
    reset.title = '恢复默认的 50 mm 视角';
    reset.onclick = () => commit({ mode: 'default' });
    head.append(el('strong', '', '摄影机'), select, reset);
    const strip = el('div', 'camera-keys');
    const count = el('small');
    function keyButton(label, text, fn) {
      const b = el('button', '', text);
      b.title = label;
      b.setAttribute('aria-label', label);
      b.onclick = () => {
        stop();
        fn();
      };
      strip.append(b);
      return b;
    }
    function jump(to) {
      seek.value = to;
      seek.dispatchEvent(new Event('input'));
    }
    let before, after;
    const prev = keyButton('上一个摄影机关键帧', '‹', () => jump(before));
    const key = keyButton('添加或删除摄影机关键帧', '◇', () => {
      try {
        commit(toggleKey(committed(), time()));
      } catch (e) {
        reject(e);
      }
    });
    const next = keyButton('下一个摄影机关键帧', '›', () => jump(after));
    strip.append(count);
    panel.append(head, strip);
    const fields = [];
    function number(label, read, write, min, max, step) {
      const field = el('input');
      field.type = step ? 'range' : 'number';
      field.setAttribute('aria-label', label + (step ? ' 滑块' : ''));
      field.step = step || 'any';
      field.min = min;
      field.max = max;
      field.onfocus = stop;
      field.oninput = () => {
        stop();
        const value = field.valueAsNumber;
        try {
          if (!Number.isFinite(value)) throw Error('请输入有效数值');
          const pose = cameraAt(committed(), time());
          write(pose, value);
          preview(pose);
          field.setCustomValidity('');
        } catch (e) {
          pending = undefined;
          field.setCustomValidity(e.message);
          paint();
        }
      };
      field.onchange = () => {
        if (!field.validity.valid) {
          const message = field.validationMessage;
          field.setCustomValidity('');
          field.value = rounded(read(cameraAt(committed(), time())));
          return reject(Error(message));
        }
        flush();
      };
      field.onkeydown = (event) => {
        if (event.key === 'Escape') {
          cancel();
          field.setCustomValidity('');
          field.value = rounded(read(cameraAt(committed(), time())));
          field.blur();
          paint();
        } else if (event.key === 'Enter') field.blur();
      };
      fields.push({ field, read });
      return field;
    }
    function rounded(value) {
      return String(Number(value.toFixed(3)));
    }
    function row(label, ...fields) {
      const line = el('div', 'camera-row');
      line.append(el('span', '', label), ...fields);
      panel.append(line);
    }
    for (const [attr, label] of [
      ['position', '位置'],
      ['target', '目标点'],
    ]) {
      const inputs = Array.from('XYZ', (axis, i) => {
        const cell = el('label', 'camera-coordinate');
        const input = number(
          label + ' ' + axis,
          (p) => p[attr][i],
          (p, v) => (p[attr][i] = v),
          -1e6,
          1e6,
        );
        cell.append(el('span', '', axis), input);
        return cell;
      });
      row(label, ...inputs);
    }
    function scalar(label, attr, min, max, range, unit) {
      const read = (p) => p[attr],
        write = (p, v) => (p[attr] = v);
      const slider = number(label, read, write, range[0], range[1], 0.1);
      const field = number(label, read, write, min, max);
      row(label, slider, field, el('small', '', unit));
    }
    scalar('焦距', 'focal_mm', 1, 1000, [1, 150], 'mm');
    scalar('滚转', 'roll', -3600, 3600, [-180, 180], '°');
    const pixels = number(
      '缩放像素',
      (p) => zoom(p.focal_mm),
      (p, v) => (p.focal_mm = focal(v)),
      Math.floor(zoom(1) * 1000) / 1000,
      Math.ceil(zoom(1000) * 1000) / 1000,
    );
    const fov = el('small', 'camera-fov');
    row('缩放', pixels, el('small', '', 'px'), fov);
    const note = el('div', 'camera-hint');
    panel.append(note);
    parent.append(panel);
    display = (camera, pose) => {
      select.value = camera.mode;
      for (const { field, read } of fields) {
        if (document.activeElement !== field || field.type === 'range')
          field.value = rounded(read(pose));
      }
      fov.textContent =
        '水平视角 ' + ((Math.atan(18 / pose.focal_mm) * 360) / Math.PI).toFixed(1) + '°';
      const keys = cameraKeys(camera);
      strip.hidden = !keys;
      if (keys) {
        const t = time();
        before = keys.findLast((k) => k.seconds < t)?.seconds;
        after = keys.find((k) => k.seconds > t)?.seconds;
        prev.disabled = before === undefined;
        next.disabled = after === undefined;
        const on = keys.some((k) => k.seconds === t);
        key.textContent = on ? '◆' : '◇';
        key.setAttribute('aria-pressed', String(on));
        key.title = on ? '删除当前关键帧' : '在当前时间添加关键帧';
        count.textContent = keys.length + ' 个关键帧';
      }
      const help = keys
        ? '调节会自动记录当前关键帧。选「手动」可固定机位。'
        : '拖动预览环绕，按住 Shift 拖动平移，滚轮推拉。';
      if (note.textContent !== help) note.textContent = help;
    };
    sample();
  }

  function enable(active) {
    canvas.classList.toggle('camera-input', !!active);
    canvas.title = active ? '拖动环绕 · Shift 拖动平移 · 滚轮推拉' : '';
  }
  canvas.addEventListener('pointerdown', (event) => {
    if (!canvas.classList.contains('camera-input') || event.button !== 0 || !event.isPrimary)
      return;
    stop();
    flush();
    drag = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      pose: cameraAt(committed(), time()),
      kind: event.shiftKey ? 'pan' : 'orbit',
    };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.x,
      dy = event.clientY - drag.y;
    if (!pending && Math.hypot(dx, dy) < 2) return;
    try {
      preview(navigate(drag.pose, drag.kind, dx, dy, canvas.clientWidth));
    } catch (e) {
      reject(e);
    }
  });
  canvas.addEventListener('pointerup', (event) => {
    if (drag?.pointer !== event.pointerId) return;
    drag = undefined;
    flush();
  });
  for (const name of ['pointercancel', 'lostpointercapture'])
    canvas.addEventListener(name, (event) => {
      if (drag?.pointer === event.pointerId) {
        cancel();
        paint();
      }
    });
  canvas.addEventListener(
    'wheel',
    (event) => {
      if (!canvas.classList.contains('camera-input') || drag || event.ctrlKey || event.metaKey)
        return;
      event.preventDefault();
      stop();
      const delta =
        event.deltaY *
        (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1);
      try {
        preview(
          navigate(cameraAt(pending ?? committed(), time()), 'dolly', 0, delta, canvas.clientWidth),
        );
        clearTimeout(wheelTimer);
        wheelTimer = setTimeout(flush, 180);
      } catch (e) {
        reject(e);
      }
    },
    { passive: false },
  );
  return { mount, sample, cancel, enable, flush, time };
}
