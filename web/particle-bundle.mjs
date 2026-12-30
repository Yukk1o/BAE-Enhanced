import {
  alias,
  assert,
  blank,
  checkedValue,
  clone,
  create,
  describe,
  edge,
  fieldType,
  find,
  inputDef,
  internal,
  library,
  numeric,
  order,
  outputDef,
  setValue,
  target,
  typeLabels,
  unique,
  value,
  wireKey,
} from './particle-graph.mjs';

export const limits = { nodes: 250, depth: 8, pins: 48, bytes: 6_000_000, images: 3_500_000 };
const keyPattern = /^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/;
const record = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const validKey = (k) =>
  typeof k === 'string' && keyPattern.test(k) && !Object.hasOwn(Object.prototype, k);
function nameOf(s, what = '名称') {
  assert(
    typeof s === 'string' && s.trim() && s.length <= 80 && !/[\u0000-\u001f\u007f]/.test(s),
    what + ' 应为 1 到 80 个可见字符',
  );
  return s.trim().normalize('NFC');
}
export function typeId(plugin, type) {
  const check = (s) => {
    const v = nameOf(s, '插件 ID 和类型名');
    assert(!/[:：]/.test(v), '插件 ID 和类型名中不能另含冒号');
    return v;
  };
  return check(plugin) + ':' + check(type);
}
export function checkTypeId(key) {
  const parts = typeof key === 'string' ? key.split(':') : [];
  assert(parts.length === 2 && typeId(...parts) === key, '注册键应为「插件ID:类型名」');
  return key;
}
const pinShape = (p) => [p.key, p.type, p.name, p.default, p.min, p.max, p.step];
function validatePins(pins, inputs) {
  assert(Array.isArray(pins) && pins.length <= limits.pins, '每侧最多 ' + limits.pins + ' 个端口');
  const keys = new Set(),
    labels = new Set();
  for (const p of pins) {
    assert(record(p) && validKey(p.key) && !keys.has(p.key), '端口键无效或重复');
    const name = nameOf(p.name, '端口名');
    assert(!labels.has(name), '同一侧的端口不能重名，请修改「' + name + '」');
    assert(typeof p.type === 'string' && Object.hasOwn(typeLabels, p.type), '未知的端口类型');
    keys.add(p.key);
    labels.add(name);
    if (numeric.includes(p.type)) {
      for (const k of ['min', 'max', 'step'])
        assert(p[k] === undefined || Number.isFinite(p[k]), '无效的控件范围');
      assert((p.min ?? -1e7) <= (p.max ?? 1e7) && (p.step ?? 1) > 0, '无效的范围或步长');
    }
    if (inputs && fieldType(p)) checkedValue(p, p.default);
    else assert(p.default === undefined, '此端口不能指定默认值');
  }
}
export function checkGraph(graph, enclosing = null) {
  let total = 0,
    images = 0;
  function walk(g, parent, depth) {
    assert(depth <= limits.depth, '封装最多嵌套 ' + limits.depth + ' 层');
    assert(
      g?.format === 'bae-particle-graph' &&
        g.version === 1 &&
        Array.isArray(g.nodes) &&
        Array.isArray(g.connections),
      '需要第 1 版粒子图',
    );
    nameOf(g.name, '工程名');
    total += g.nodes.length;
    assert(
      total <= limits.nodes && g.connections.length <= limits.nodes * limits.pins,
      '图超过 ' + limits.nodes + ' 个节点的预算',
    );
    const ids = new Set(),
      sinks = new Set(),
      boundary = { inlet: 0, outlet: 0, display: 0 };
    for (const n of g.nodes) {
      assert(record(n) && validKey(n.id) && !ids.has(n.id), '节点 ID 无效或重复');
      ids.add(n.id);
      assert(
        Array.isArray(n.position) &&
          n.position.length === 2 &&
          n.position.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e6),
        '无效的节点位置',
      );
      if (n.display_name !== undefined) nameOf(n.display_name);
      assert(n.collapsed === undefined || typeof n.collapsed === 'boolean', '节点折叠状态无效');
      const op = n.operation;
      assert(record(op) && typeof op.kind === 'string', '找不到节点类型');
      if (internal(n)) {
        boundary[op.kind]++;
        if (op.kind !== 'display') {
          const expected = parent?.[op.kind === 'inlet' ? 'inputs' : 'outputs'];
          assert(
            expected &&
              Array.isArray(op.ports) &&
              op.ports.length === expected.length &&
              op.ports.every(
                (p, i) => JSON.stringify(pinShape(p)) === JSON.stringify(pinShape(expected[i])),
              ),
            '子图边界和端口签名不一致',
          );
        }
      } else if (op.kind === 'bundle') {
        nameOf(op.name, '节点名');
        if (op.typeId !== undefined) checkTypeId(op.typeId);
        assert(op.icon === undefined || validKey(op.icon), '仅支持内置图标键');
        validatePins(op.inputs, true);
        validatePins(op.outputs, false);
        assert(op.outputs.length, '请至少选择一个输出');
        walk(op.body, op, depth + 1);
      } else {
        assert(Object.hasOwn(library, op.kind), '此文件使用了不支持的基础节点');
        assert(
          op.body === undefined && op.inputs === undefined && op.outputs === undefined,
          '基础节点不能覆盖内置接口',
        );
      }
      if (op.image !== undefined) {
        assert(
          op.kind === 'bitmap' &&
            typeof op.image === 'string' &&
            /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(op.image),
          '仅可嵌入 PNG 或 JPEG',
        );
        images += op.image.length;
        assert(images <= limits.images, '图片总量过大，请降低尺寸');
      }
      describe(op);
      assert(op.values === undefined || record(op.values), '无效的节点控件');
      for (const [key, v] of Object.entries(op.values ?? {})) {
        const p = inputDef(n, key);
        assert(p && p.default !== undefined && fieldType(p), '未知的控件键');
        checkedValue(p, v);
      }
    }
    assert(
      parent
        ? boundary.inlet === 1 && boundary.outlet === 1 && !boundary.display
        : !boundary.inlet && !boundary.outlet && boundary.display <= 1,
      '子图须有一对边界节点，主图最多有一个最终输出',
    );
    for (const { from, to } of g.connections) {
      const a = find(g, from.node),
        b = find(g, to.node);
      const p = a && outputDef(a, from.port),
        q = b && inputDef(b, to.port);
      assert(p && q, '连接指向不存在的端口');
      assert(p.type === q.type, '端口类型不匹配，请先断开原有连线');
      assert(!sinks.has(wireKey(to)), '一个输入不能有多条连线');
      sinks.add(wireKey(to));
    }
    order(g);
  }
  walk(graph, enclosing, 0);
  return graph;
}
export function checkBundle(op) {
  const g = blank();
  assert(op?.kind === 'bundle', '所选文件不是封装节点');
  g.nodes.push({ id: 'check', operation: op, position: [0, 0] });
  checkGraph(g);
  return op;
}
export const bundleFile = (op) => ({
  format: 'bae-node-bundle',
  version: 1,
  node: clone(checkBundle(op)),
});
export function readFile(text) {
  assert(
    typeof text === 'string' && text.length <= limits.bytes,
    '文件过大，请使用 6 MB 以内的工程',
  );
  const doc = JSON.parse(text);
  if (doc?.format === 'bae-node-bundle') {
    assert(doc.version === 1, '不支持的节点包版本');
    checkBundle(doc.node);
  } else checkGraph(doc);
  return doc;
}
export function withLibrary(list, op) {
  checkBundle(op);
  const raw = JSON.stringify(op);
  for (const registered of list) {
    if (JSON.stringify(registered) === raw) return list;
    assert(
      !op.typeId || op.typeId !== registered.typeId,
      '类型 ' + op.typeId + ' 已有其他定义，请换一个类型名',
    );
  }
  return [...list, clone(op)];
}

const identity = (x) => target(x.node, x.port);
const hasDefault = (p) => p.default !== undefined;
export function portSpec(name, type, key, input) {
  assert(Object.hasOwn(typeLabels, type), '未知类型');
  const p = { key, name: nameOf(name, '端口名'), type };
  if (input && fieldType(p)) p.default = type === 'color' ? [1, 1, 1, 1] : 0;
  return p;
}
function labelOnce(names, text) {
  let label = text,
    i = 2;
  while (names.has(label)) label = text.slice(0, 74) + ' ' + i++;
  names.add(label);
  return label;
}
export function planBundle(g, ids) {
  const nodes = g.nodes.filter((n) => ids.includes(n.id) && !internal(n)),
    chosen = new Set(nodes.map((n) => n.id));
  assert(nodes.length, '请先选择要封装的节点');
  const inputs = [],
    outputs = [],
    byFrom = new Map(),
    incoming = new Map(g.connections.map((e) => [wireKey(e.to), e.from]));
  const inNames = new Set(),
    outNames = new Set();
  for (const n of nodes) {
    const def = describe(n.operation);
    for (const p of def.inputs) {
      const to = target(n.id, p.key),
        from = incoming.get(wireKey(to));
      if (from && chosen.has(from.node)) continue;
      const prev = from && byFrom.get(wireKey(from));
      if (prev) {
        prev.targets.push(to);
        continue;
      }
      const pin = { ...p, key: 'in' + (inputs.length + 1), name: labelOnce(inNames, p.name) };
      if (hasDefault(p)) pin.default = clone(value(n, p));
      const spec = {
        pin,
        from,
        targets: [to],
        source: alias(n),
        required: !!from,
        enabled: !!from || !fieldType(p),
      };
      inputs.push(spec);
      if (from) byFrom.set(wireKey(from), spec);
    }
    for (const p of def.outputs) {
      const from = target(n.id, p.key);
      const edges = g.connections.filter((e) => wireKey(e.from) === wireKey(from)),
        targets = edges.filter((e) => !chosen.has(e.to.node)).map((e) => e.to);
      const pin = {
        key: 'out' + (outputs.length + 1),
        name: labelOnce(outNames, p.name),
        type: p.type,
      };
      outputs.push({
        pin,
        from,
        targets,
        source: alias(n),
        required: !!targets.length,
        enabled: !!targets.length || !edges.length,
      });
    }
  }
  return { ids: [...chosen], inputs, outputs };
}
function normalized(p) {
  return { ...clone(p), name: nameOf(p.name, '端口名') };
}
function replaceSelection(g, selected) {
  return {
    ...g,
    nodes: g.nodes.filter((n) => !selected.has(n.id)),
    connections: g.connections.filter(
      (e) => !selected.has(e.from.node) && !selected.has(e.to.node),
    ),
  };
}
function portNode(body, kind, ports, pos) {
  return create(body, { kind, ports: clone(ports) }, pos, unique(body, kind));
}
function verifyEdit(next, parent) {
  try {
    checkGraph(next, parent);
  } catch (e) {
    if (e.message.includes('循环')) throw Error('封装后会形成循环，请把路径上的中间节点一起选入');
    throw e;
  }
}
export function pack(g, plan, settings = {}, parent = null) {
  const chosen = new Set(plan.ids),
    before = g.nodes.filter((n) => chosen.has(n.id) && !internal(n));
  assert(chosen.size && chosen.size === before.length, '选区已变化，请重新选择');
  const remaining = replaceSelection(g, chosen),
    left = Math.min(...before.map((n) => n.position[0])),
    right = Math.max(...before.map((n) => n.position[0])),
    top = Math.min(...before.map((n) => n.position[1]));
  const body = blank(nameOf(settings.name ?? '我的节点')),
    active = (items) => items.filter((item) => item.enabled || item.required);
  const input = active(plan.inputs),
    output = active(plan.outputs);
  const op = {
    kind: 'bundle',
    name: body.name,
    icon: settings.icon ?? 'group',
    values: {},
    inputs: input.map((i) => normalized(i.pin)),
    outputs: output.map((i) => normalized(i.pin)),
    body,
  };
  if (settings.typeId) op.typeId = checkTypeId(settings.typeId);
  body.nodes = clone(before);
  body.connections = clone(
    g.connections.filter((e) => chosen.has(e.from.node) && chosen.has(e.to.node)),
  );
  const inlet = portNode(body, 'inlet', op.inputs, [left - 265, top]),
    outlet = portNode(body, 'outlet', op.outputs, [right + 265, top]);
  const group = create(remaining, 'bundle', [(left + right) / 2, top], unique(g));
  for (const { pin, from, targets = [] } of input) {
    if (from) remaining.connections.push({ from: identity(from), to: target(group.id, pin.key) });
    for (const to of targets)
      body.connections.push({ from: target(inlet.id, pin.key), to: identity(to) });
  }
  for (const { pin, from, targets = [] } of output) {
    if (from) body.connections.push({ from: identity(from), to: target(outlet.id, pin.key) });
    for (const to of targets)
      remaining.connections.push({ from: target(group.id, pin.key), to: identity(to) });
  }
  group.operation = op;
  verifyEdit(remaining, parent);
  Object.assign(g, remaining);
  return group;
}
export function editInterface(g, id, settings, parent = null) {
  const next = clone(g),
    n = find(next, id),
    op = n?.operation;
  assert(op?.kind === 'bundle', '请选择要编辑的封装');
  op.name = op.body.name = nameOf(settings.name, '节点名');
  op.icon = settings.icon;
  if (settings.typeId) op.typeId = checkTypeId(settings.typeId);
  else delete op.typeId;
  for (const side of ['inputs', 'outputs']) {
    const inlet = side === 'inputs',
      old = op[side],
      pins = settings[side].map(normalized);
    const boundary = op.body.nodes.find((n) => n.operation.kind === (inlet ? 'inlet' : 'outlet'));
    for (const p of old) {
      const keep = pins.find((x) => x.key === p.key);
      if (keep) assert(keep.type === p.type, '已绑定端口不能直接修改类型');
      else {
        const uses = (list, dir, node) =>
          list.some((e) => e[dir].node === node && e[dir].port === p.key);
        assert(
          !uses(next.connections, inlet ? 'to' : 'from', id) &&
            !uses(op.body.connections, inlet ? 'from' : 'to', boundary.id),
          '请先断开「' + p.name + '」内外两侧的连线',
        );
        if (inlet && op.values) delete op.values[p.key];
      }
    }
    boundary.operation.ports = clone(pins);
    op[side] = pins;
  }
  checkGraph(next, parent);
  Object.assign(g, next);
  return find(g, id);
}

export function insertCopies(g, nodes, edges, delta = [0, 0]) {
  const remap = new Map();
  for (const node of nodes) {
    if (internal(node)) continue;
    const copy = clone(node);
    copy.id = unique(g);
    copy.position = copy.position.map((v, i) => v + delta[i]);
    g.nodes.push(copy);
    remap.set(node.id, copy.id);
  }
  for (const { from, to } of edges) {
    if (remap.has(from.node) && remap.has(to.node))
      g.connections.push(edge(remap.get(from.node), from.port, remap.get(to.node), to.port));
  }
  return remap;
}
export function unpack(g, id, parent = null) {
  const n = find(g, id),
    op = n?.operation;
  assert(op?.kind === 'bundle', '请选择一个封装节点');
  const next = clone(replaceSelection(g, new Set([id]))),
    members = op.body.nodes.filter((m) => !internal(m));
  const delta = members.length
    ? n.position.map((v, i) => v - Math.min(...members.map((m) => m.position[i])))
    : [0, 0];
  const map = insertCopies(next, members, op.body.connections, delta);
  const resolve = (from, to) => {
    if (!from) return;
    if (map.has(from.node)) {
      next.connections.push({ from: target(map.get(from.node), from.port), to });
      return;
    }
    const upstream = g.connections.find((e) => e.to.node === id && e.to.port === from.port);
    if (upstream) next.connections.push({ from: identity(upstream.from), to });
    else {
      const p = inputDef(n, from.port);
      if (p && hasDefault(p)) setValue(find(next, to.node), to.port, value(n, p));
    }
  };
  const sources = new Map();
  for (const { from, to } of op.body.connections) {
    if (!map.has(to.node)) sources.set(to.port, from);
    else if (!map.has(from.node)) resolve(from, target(map.get(to.node), to.port));
  }
  for (const { from, to } of g.connections)
    if (from.node === id) resolve(sources.get(from.port), identity(to));
  checkGraph(next, parent);
  Object.assign(g, next);
  return [...map.values()];
}
