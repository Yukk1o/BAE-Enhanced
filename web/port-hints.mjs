import { createPresentation, table } from './port-table.mjs';
import { presetOf } from './procedural.mjs';

const presentation = createPresentation(table);
export const language = () => document.documentElement.lang.startsWith('en') ? 'en' : 'zh';

export function describe(op, side, port, type) {
  const preset = presetOf(op);
  const key = preset ? `${preset.group}:${preset.id}` :
    op.kind === 'sample_image' && op.coordinates === 'pixels' ? 'sample_image:pixels' : op.kind;
  const endpoint = { key, side, port, type, exactPreset: !!preset };
  const hint = presentation.describe(endpoint, language());
  const text = hint ? [hint.name, hint.axes.join('/'), hint.unit].filter(Boolean).join(' ') : type;
  return { endpoint, text, axes: hint?.axes };
}

export function conflict(a, b) {
  return presentation.warning(a.endpoint, b.endpoint, language())?.text;
}
