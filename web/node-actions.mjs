import * as graph from './graph.mjs';
import { channelFamilies, conversionOptions } from './conversions.mjs';
import { mathLabels } from './math-labels.mjs';

const lang = () => document.documentElement.lang.startsWith('en') ? 'en' : 'zh';
const text = (zh, en) => lang() === 'zh' ? zh : en;
const dimension = (type) => ({
  float: text('数值', 'Scalar'), vec2: '2D', vec3: '3D', color: text('颜色', 'Color'),
})[type];
export const family = kind => channelFamilies.find(f => f.choices.includes(kind));

export function channelSelect(node, editor, notify) {
  const current = node.operation.kind, group = family(current);
  if (!group) return;
  const s = document.createElement('select');
  s.className = 'channel-type';
  s.title = text('通道类型', 'Channel type');
  s.setAttribute('aria-label', s.title);
  for (const key of group.choices)
    s.add(new Option(dimension(key.split('_')[1]), key, false, key === current));
  const revision = editor.status().revision;
  s.onchange = () => {
    try {
      editor.apply('channel_type', { revision, id: node.id, kind: s.value });
    } catch (error) {
      s.value = current;
      notify(error.message);
    }
  };
  return s;
}

// Compare by exact key AND type. Array position is not a channel identifier.
export function switchChannel(g, id, kind, ports) {
  const n = graph.node(g, id);
  if (!family(n.operation.kind)?.choices.includes(kind)) throw Error('Invalid channel type');
  const old = ports(n.operation), next = ports({ kind });
  for (const side of ['outputs', 'inputs']) {
    const direction = side === 'outputs' ? 'from' : 'to';
    for (const c of g.connections) {
      const end = c[direction];
      if (end.node !== id) continue;
      const type = old[side].find(([k]) => k === end.port)?.[1];
      if (!type || !next[side].some(([k,t]) => k === end.port && t === type))
        throw Error(`${text('请先断开', 'Disconnect first')} ${id}.${end.port}`);
    }
  }
  function refers(value) {
    if (typeof value === 'string') return value === id || value.startsWith(id + '.');
    return value && typeof value === 'object' &&
      (Object.hasOwn(value, id) || Object.values(value).some(refers));
  }
  const metadata = Object.fromEntries(Object.entries(g).filter(([k]) =>
    !['nodes','connections','name','id','english_name','format','format_version','working_space','alpha_mode'].includes(k)));
  if (Object.keys(n.input_defaults ?? {}).length || Object.keys(n.operation).length !== 1 ||
      Object.keys(n).some(k => !['id','operation','position','collapsed','version','display_name','input_defaults'].includes(k)) ||
      refers(metadata)) throw Error(text('请先检查绑定或组端口', 'Check bindings and group ports'));
  n.operation.kind = kind;
}

const dimensions = ['vec2', 'vec3', 'color'];
const numeric = (type) => conversionOptions(type).filter(c => c.nodes.length === 1);
export function canConvert(from, to) {
  return conversionOptions(from, to).some(c => c.nodes.length === 1);
}

// Every row owns a complete edit. Folding and searching only change the view.
export function menuItems(app, wire, insert) {
  const rows = [], { from, to } = wire;
  const type = (end, side) => end && app.ports(graph.node(app.current.graph, end.node).operation)
    [side].find(([key]) => key === end.port)?.[1];
  const src = type(from, 'outputs'), dst = type(to, 'inputs');
  if ((from && !src) || (to && !dst)) throw Error('Invalid endpoint');
  function add(op, key, name, group, aliases, familyId, label, input, output) {
    const category = familyId === 'split' || familyId === 'combine' ? 'channels' : group;
    rows.push([name, key, () => insert({ operation: op, from, to, input, output }),
      category, { aliases, familyId, label }]);
  }
  if (!from || !to) {
    for (const base of graph.catalog) {
      const math = base.kind === 'math' && mathLabels[base.operation];
      const types = math ? math[2]
        : base.kind === 'splat' ? ['vec2','vec3'] : [null];
      for (const dim of types) {
        const op = dim ? { ...base, value_type: dim } : base;
        const preset = graph.presetOf(op), channels = family(op.kind);
        const key = math ? `math:${op.operation}:${dim}` : dim ? `splat:${dim}` :
          preset?.id || op.operation || op.kind;
        const kind = preset?.group ?? op.kind;
        const heading = channels?.[lang()] ?? (math ? text(math[0],math[1]) : graph.title(op));
        const variant = dim ?? (channels && key.split('_')[1]);
        const title = variant ? `${heading} · ${dimension(variant)}` : heading;
        const aliases = [graph.title(op), op.operation, math?.[0], math?.[1], channels?.en, channels?.zh,
          dim && base.kind === 'splat' ? `scalar to ${dimension(dim)} repeat 扩展数值` : '',
          channels ? `${channels.en} ${dimension(variant)}` : '',
          variant === 'vec2' ? '二维向量 2D' : variant === 'vec3' ? '三维向量 3D' :
          variant === 'color' ? '颜色通道 color' : ''].join(' ');
        const io = (from || to) && app.ports(op);
        const pins = from ? io.inputs.filter(([,t]) => t === src)
          : to ? io.outputs.filter(([,t]) => t === dst) : [[undefined]];
        const familyId = channels?.id ?? (math ? `math:${op.operation}` : `${key}:${rows.length}`);
        for (const [pin] of pins) {
          const name = pin ? `${title} → ${pin}` : title;
          add(op, key, name, kind, aliases + (channels ? ` ${channels.zh}${variant === 'vec2' ? '二维向量' : variant === 'vec3' ? '三维向量' : '颜色通道'}` : ''),
            familyId,
            heading, from ? pin : undefined, to ? pin : undefined);
          rows.at(-1)[4].legacy = graph.title(op);
        }
      }
    }
  }
  if (!dst || dst === 'float') {
    for (const t of src ? [src] : dimensions) for (const c of numeric(t)) {
      const key = c.nodes[0].key;
      const op = c.id === 'length' ? { kind:'math', operation:'length', value_type:t } : {kind:key};
      add(op, `convert:${t}:${c.id}`, `${dimension(t)} · ${c[lang()]} → ${c.output.port}`, 'convert',
        `转为数值 convert to scalar float ${c.zh} ${c.en} ${t}`, 'convert',
        text('转为数值','Convert to scalar'), c.input.port, c.output.port);
    }
  } else if (src === 'float' && canConvert(src, dst)) {
    add({ kind:'splat', value_type:dst }, `splat:${dst}`, `${text('扩展数值','Repeat scalar')} → ${dimension(dst)}`,
      'splat', '扩展向量 repeat scalar', 'splat', '', 'value', 'value');
  }
  return rows;
}
