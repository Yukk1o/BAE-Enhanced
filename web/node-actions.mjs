import * as graph from './graph.mjs';
import { channelFamilies, conversionOptions, planConversion } from './conversions.mjs';
import { mathLabels } from './math-labels.mjs';
import { nodePurposes } from './picker-purpose.mjs';
import { definitions } from './command-catalog.mjs';

const lang = () => document.documentElement.lang.startsWith('en') ? 'en' : 'zh';
const text = (zh, en) => lang() === 'zh' ? zh : en;
const dimension = (type) => ({
  float: text('数值', 'Scalar'), vec2: '2D', vec3: '3D', color: text('颜色', 'Color'),
})[type];
const catalogLabels = new Map(definitions.map(def => [def.key, def.labels]));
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
  return conversionOptions(from, to).length > 0;
}

// Only an explicit declaration on this exact literal can authorize decoding.
function combination(g, from, to, src, dst) {
  if (!from || !to || from.node === to.node || g.alpha_mode !== 'straight') return;
  if (src === 'float' && dst === 'color') return 'gray';
  if (src === 'color' && dst === 'float' && from.port === 'value' &&
      graph.node(g, from.node).operation.kind === 'color') return 'luminance';
}

function creationEntry(key) {
  const [kind, operation, value_type] = key.split(':');
  const base = graph.catalog.find(op => op.kind === kind && op.operation === operation);
  if (!base || (value_type && !mathLabels[operation]?.[2].includes(value_type)))
    throw Error(`Missing conversion template: ${key}`);
  return { role:'palette', template:{ version:1, operation:value_type ? {...base, value_type} : base } };
}

// Called only by the interactive editor with a detached copy. An existing
// wire remains untouched until the user has seen both exact endpoints.
export function compose(draft, ports, {from, to, recipe}, confirm) {
  const g = draft.graph, a = graph.node(g, from.node), b = graph.node(g, to.node);
  const src = ports(a.operation).outputs.find(([k]) => k === from.port)?.[1];
  const dst = ports(b.operation).inputs.find(([k]) => k === to.port)?.[1];
  const occupied = g.connections.filter(c => c.to.node === to.node && c.to.port === to.port);
  const old = occupied[0], ids = new Set([from.node, to.node, old?.from.node]);
  const protectedNode = n => n.operation.kind === 'parameter' || n.operation.kind === 'wgsl' ||
    Object.keys(n.input_defaults ?? {}).length || Object.keys(n).some(k =>
      !['id','version','position','operation','display_name','collapsed','input_defaults'].includes(k));
  if (!recipe || recipe !== combination(g,from,to,src,dst) || occupied.length > 1 ||
      g.format !== 'baegraph' || g.public_parameters.length ||
      Object.keys(g).some(k => !['format','format_version','name','english_name','id','working_space',
        'alpha_mode','nodes','connections','public_parameters','images'].includes(k)) ||
      g.nodes.some(n => ids.has(n.id) && protectedNode(n)) ||
      draft.options.controls?.some(c => ids.has(c.node)) ||
      (old && [old,old.from,old.to].some(o => Object.keys(o).length !== 2)))
    throw Error(text('请先核对绑定、分组和端口','Check bindings, groups and ports first'));
  const label = p => `${p.node} [${p.port}]`;
  const luma = recipe === 'luminance';
  const question = luma
    ? text('我确认源为直色 sRGB。解码一次，忽略 A，插入 5 个节点计算相对亮度。',
      'I confirm straight sRGB. Decode once, ignore alpha and add 5 luminance nodes.')
    : text('插入 2 个节点，RGB 共用数值，A = 1。','Add 2 nodes with equal RGB and A = 1.');
  if (!confirm(`${label(from)} → ${label(to)}\n${question}`)) return;
  if (old && !confirm(`${text('替换已有连线？','Replace existing wire?')}\n${label(old.from)} → ${label(to)}`)) return;
  const space = luma ? 'srgb' : undefined;
  const spec = conversionOptions(src,dst,space).find(c => c.id === recipe);
  const catalog = {
    nodes: Object.fromEntries(spec.nodes.map(({key}) => [key, creationEntry(key)])),
    document: {limits:{idPattern:'^[a-zA-Z0-9_.-]{1,128}$', finiteAbsMax:1e7}},
  };
  const used = new Set([...g.nodes.map(n => n.id), ...(draft.options.wgsl_ids ?? []).map(w => w.node)]);
  const plan = planConversion(catalog, {
    from:src, to:dst, space, choice:recipe, source:from, target:to,
    position:[a.position[0], Math.max(...g.nodes.map(n => n.position[1])) + 420],
    allocate(part) {
      const base = `cv_${part}`;
      let id = base, i = 0;
      while (used.has(id)) id = `${base}_${++i}`;
      used.add(id);
      return id;
    },
  });
  for (const n of plan.nodes) graph.create(g,n.operation,n.position,n.id);
  const edges = plan.connections;
  if (old) g.connections[g.connections.indexOf(old)] = edges.pop();
  g.connections.push(...edges);
  return plan.output;
}

// Every row owns a complete edit. Folding and searching only change the view.
export function wireTypes(app, {from, to}) {
  const type = (end, side) => end && app.ports(graph.node(app.current.graph, end.node).operation)
    [side].find(([key]) => key === end.port)?.[1];
  const src = type(from, 'outputs'), dst = type(to, 'inputs');
  if ((from && !src) || (to && !dst)) throw Error(text('端口已失效', 'Port is no longer available'));
  return {src, dst};
}

export function menuItems(app, wire, insert, {src, dst} = wireTypes(app, wire)) {
  const rows = [], { from, to } = wire;
  const loose = !!from !== !!to;
  function add(op, key, name, group, aliases, familyId, label, input, output) {
    const category = familyId === 'split' || familyId === 'combine' ? 'channels' : group;
    rows.push([name, key, () => insert({ operation: op, from, to, input, output }),
      category, { aliases, familyId, label,
        purposes: nodePurposes(op.kind, group, category === 'convert') }]);
  }
  if (!from || !to) {
    for (const [index, base] of graph.catalog.entries()) {
      const math = base.kind === 'math' && mathLabels[base.operation];
      const types = math ? math[2]
        : base.kind === 'splat' ? ['vec2','vec3'] : [null];
      for (const dim of types) {
        const op = dim ? { ...base, value_type: dim } : base;
        if (loose && !graph.canCreate(app.current.graph, op)) continue;
        const preset = graph.presetOf(op), channels = family(op.kind);
        const key = math ? `math:${op.operation}:${dim}` : dim ? `splat:${dim}` :
          preset?.id || op.operation || op.kind;
        const kind = preset?.group ?? op.kind;
        const catalogKey = op.kind === 'color_math' ? `color_math:${op.operation}` : key;
        const names = loose ? catalogLabels.get(catalogKey) : undefined;
        const heading = channels?.[lang()] ?? (math ? text(math[0],math[1]) :
          (lang() === 'en' && names?.english_name) || graph.title(op));
        const variant = dim ?? (channels && key.split('_')[1]);
        const title = variant ? `${heading} · ${dimension(variant)}` : heading;
        const aliases = [graph.title(op), op.operation, math?.[0], math?.[1], channels?.en, channels?.zh,
          names?.name, names?.english_name, loose ? op.kind : '',
          dim && base.kind === 'splat' ? `scalar to ${dimension(dim)} repeat 扩展数值` : '',
          channels ? `${channels.en} ${dimension(variant)}` : '',
          variant === 'vec2' ? '二维向量 2D' : variant === 'vec3' ? '三维向量 3D' :
          variant === 'color' ? '颜色通道 color' : ''].join(' ');
        const io = (from || to) && app.ports(op);
        const pins = from ? io.inputs.filter(([,t]) => t === src)
          : to ? io.outputs.filter(([,t]) => t === dst) : [[undefined]];
        const familyId = channels?.id ?? (math ? `math:${op.operation}` :
          `${key}:${loose ? index : rows.length}`);
        for (const [pin] of pins) {
          const name = pin ? `${title} → ${pin}` : title;
          const portNames = loose && pin && names?.[from ? 'inputs' : 'outputs']?.[pin];
          add(op, key, name, kind, aliases + ` ${portNames?.name ?? ''} ${portNames?.english_name ?? ''}` +
            (channels ? ` ${channels.zh}${variant === 'vec2' ? '二维向量' : variant === 'vec3' ? '三维向量' : '颜色通道'}` : ''),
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
  } else if (src === 'float' && ['vec2','vec3'].includes(dst)) {
    add({ kind:'splat', value_type:dst }, `splat:${dst}`, `${text('扩展数值','Repeat scalar')} → ${dimension(dst)}`,
      'splat', '扩展向量 repeat scalar', 'splat', '', 'value', 'value');
  }
  const recipe = combination(app.current.graph, from, to, src, dst);
  if (recipe) {
    const name = recipe === 'gray' ? text('不透明灰度 · 2 个节点','Opaque gray · 2 nodes')
      : text('确认直色 sRGB → 相对亮度 · 5 个节点','Confirm straight sRGB → luminance · 5 nodes');
    rows.push([name, `convert:${recipe}`, () => insert({recipe,from,to}), 'convert',
      {aliases:'组合 conversion ' + (recipe === 'gray' ? '灰度 grayscale' : '亮度 luminance'),
        purposes:['general']}]);
  }
  return rows;
}
