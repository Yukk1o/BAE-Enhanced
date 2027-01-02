// The native controls use a thin blue fill and editable numeric readouts.
export function fill(input) {
  const extent = input.max - input.min;
  if (extent > 0)
    input.style.setProperty('--fill', (100 * (input.valueAsNumber - input.min)) / extent + '%');
}

export function wgslValueError(port, detail) {
  if (detail && !detail.includes('invalid WGSL default, range or control metadata')) return detail;
  const en = document.documentElement.lang.startsWith('en');
  const label = (en ? port.english_name || port.name : port.name || port.english_name) || port.key;
  const limit = 1e7;
  const bounds = port.range ?? (port.type === 'float' ? [-limit, limit] : undefined);
  const range = bounds && `${Math.max(bounds[0], -limit)}…${Math.min(bounds[1], limit)}`;
  return en
    ? `Invalid value for ${label}${range ? ` · Range ${range}` : ''}`
    : `「${label}」的数值不符合端口要求${range ? ` · 范围 ${range}` : ''}`;
}

export function dragNumbers(root, onCancel) {
  root.addEventListener('pointerdown', (e) => {
    const field = e.target;
    if (
      e.pointerType !== 'mouse' ||
      e.button !== 0 ||
      !field.matches('input[type="number"]') ||
      field === document.activeElement ||
      field.disabled ||
      !Number.isFinite(field.valueAsNumber)
    )
      return;
    const original = field.valueAsNumber;
    const start = e.clientX;
    const slider = field.closest('.bai-values,.pair,.camera-row')?.querySelector('input[type=range]');
    const step = slider
      ? (slider.max - slider.min) / 320
      : Number(field.dataset.step) || Math.max(0.01, Math.abs(original) * 0.01);
    // Moving an exact number by hand should not focus or select its text.
    e.preventDefault();
    field.setPointerCapture(e.pointerId);
    const mode = new AbortController();
    const listen = (ev, fn) => field.addEventListener(ev, fn, { signal: mode.signal });
    let moved = false;
    function preview(n) {
      field.value = n;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    listen('pointermove', (event) => {
      const dx = event.clientX - start;
      if (!moved && Math.abs(dx) < 3) return;
      moved = true;
      const raw = original + dx * step * (event.shiftKey ? 0.1 : 1);
      const lo = field.min || slider?.min || -Infinity,
        hi = field.max || slider?.max || Infinity;
      const value = Number(Math.max(lo, Math.min(hi, raw)).toFixed(6));
      if (value !== field.valueAsNumber) preview(value);
    });
    listen('pointerup', () => {
      mode.abort();
      if (!moved) {
        field.focus();
        field.select();
      } else field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const cancel = () => {
      mode.abort();
      if (moved) {
        field.value = original;
        onCancel(field);
      }
    };
    listen('pointercancel', cancel);
    listen('lostpointercapture', cancel);
  });
}
