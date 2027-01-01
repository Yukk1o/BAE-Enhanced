import { definitions, gradientSpec, portTypes } from './command-catalog.mjs';

// This file also runs in the isolated script engine. Only JSON data crosses the boundary.
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const validId = x => typeof x === 'string' && /^[A-Za-z0-9_.-]{1,128}$/.test(x);
const named = x => typeof x === 'string' && x.trim() !== '' && bytes(x) <= 256;
const address = p => JSON.stringify([p.node, p.port]);
const clone = x => JSON.parse(JSON.stringify(x));
const components = x => [].concat(x, [0, 0, 0]).slice(0, 4);
const widths = new Map([['float', 1], ['vec2', 2], ['vec3', 3], ['color', 4]]);
const byKey = new Map(definitions.map(d => [d.key, d]));

function bytes(text) {
  let n = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    n += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
  }
  return n;
}

class CommandError extends Error {
  constructor(code, path, message) {
    super(message);
    this.detail = { code, path, message };
  }
}
function check(ok, path, message, code = 'E_SCHEMA') {
  if (!ok) throw new CommandError(code, path, message);
}
function shape(o, path, required, optional = []) {
  check(record(o), path, 'Expected an object');
  for (const k of required) check(own(o, k), `${path}.${k}`, 'Missing field');
  for (const k of Object.keys(o))
    check(required.includes(k) || optional.includes(k), `${path}.${k}`, 'Unsupported field', 'E_UNKNOWN');
}

function snapshot(request) {
  let remaining = 100000;
  function visit(x, depth) {
    check(--remaining >= 0 && depth <= 48, '$', 'Request too complex', 'E_LIMIT');
    if (x === null || typeof x === 'boolean' || typeof x === 'string') return;
    if (typeof x === 'number') {
      check(Number.isFinite(x) && (!Number.isInteger(x) || Number.isSafeInteger(x)), '$', 'Unsafe number');
      return;
    }
    check(typeof x === 'object', '$', 'Expected JSON data');
    const proto = Object.getPrototypeOf(x);
    check(Array.isArray(x) || proto === Object.prototype || proto === null, '$', 'Expected plain JSON');
    if (Array.isArray(x)) check(Object.keys(x).length === x.length, '$', 'Expected dense arrays');
    for (const key of Object.keys(x)) visit(x[key], depth + 1);
  }
  visit(request, 0);
  const text = JSON.stringify(request);
  check(bytes(text) <= 1048576, '$', 'Request exceeds 1 MiB', 'E_LIMIT');
  return JSON.parse(text);
}

function typed(value, type, path) {
  const finite = x => Number.isFinite(x) && Math.abs(x) <= 1e7;
  check(type === 'float' ? finite(value) :
    Array.isArray(value) && value.length === widths.get(type) && value.every(finite),
    path, `Expected ${type} within ±10000000`, 'E_VALUE');
}

function describe(node, version, path) {
  shape(node, path, ['id', 'version', 'position', 'operation'], ['display_name', 'collapsed', 'input_defaults']);
  check(validId(node.id) && node.version === 1, path, 'Invalid ID or node version');
  typed(node.position, 'vec2', path + '.position');
  if (own(node, 'display_name')) check(typeof node.display_name === 'string', path, 'Invalid display name');
  if (own(node, 'collapsed')) check(typeof node.collapsed === 'boolean', path, 'Invalid collapsed flag');
  const op = node.operation;
  check(record(op), path + '.operation', 'Missing operation');
  const def = definitions.find(d => {
    const expected = d.template.operation;
    return expected.kind === op.kind && Object.keys(expected).every(k =>
      k === 'value' || k === 'mode' || expected[k] === op[k]);
  });
  check(def, path + '.operation', 'Unsupported operation or variant', 'E_UNKNOWN');
  shape(op, path + '.operation', Object.keys(def.template.operation));
  check(version >= def.min, path, 'Operation requires a newer graph version', 'E_VERSION');
  if (widths.has(op.kind)) typed(op.value, op.kind, path + '.operation.value');
  const defaults = own(node, 'input_defaults') ? node.input_defaults : {};
  const fields = def.template.input_defaults || {};
  const required = op.kind === 'gradient' ? Object.keys(fields) : [];
  shape(defaults, path + '.input_defaults', required, Object.keys(fields));
  if (op.kind === 'gradient')
    check(gradientSpec.modes.includes(op.mode), path + '.operation.mode', 'Unknown gradient mode', 'E_UNKNOWN');
  for (const [key, input] of Object.entries(defaults)) {
    const at = `${path}.input_defaults.${key}`;
    check(version >= 2, at, 'Defaults require graph v2', 'E_VERSION');
    shape(input, at, ['type', 'value']);
    check(input.type === fields[key].type, at, 'Incorrect default type', 'E_TYPE');
    typed(input.value, input.type, at + '.value');
  }
  return { node, def, path };
}

function layout(doc, nodes) {
  const seen = new Set(), folded = new Set();
  check(Array.isArray(doc.groups) && Array.isArray(doc.folds), 'document', 'Missing groups or folds');
  doc.folds.forEach((id, i) => {
    check(nodes.has(id) && !folded.has(id), `document.folds[${i}]`, 'Unknown or repeated fold');
    folded.add(id);
  });
  doc.groups.forEach((g, i) => {
    const at = `document.groups[${i}]`;
    check(record(g) && named(g.name) && typeof g.closed === 'boolean' &&
      Array.isArray(g.ids) && g.ids.length >= 2, at, 'Invalid group');
    for (const id of g.ids) {
      check(nodes.has(id) && nodes.get(id).def.role !== 'inline' && !seen.has(id), at + '.ids', 'Invalid membership');
      seen.add(id);
    }
    for (const side of ['inputs', 'outputs']) {
      if (!own(g, side)) continue;
      const used = new Set();
      check(Array.isArray(g[side]) && g[side].length <= 512, at + '.' + side, 'Invalid group ports');
      g[side].forEach((p, j) => {
        check(record(p) && g.ids.includes(p.node) && named(p.name) &&
          nodes.get(p.node).def[side].some(q => q.key === p.port) && !used.has(address(p)),
          `${at}.${side}[${j}]`, 'Invalid or repeated group port', 'E_PORT');
        used.add(address(p));
      });
    }
  });
}

function endpoints(nodes, wire, path, allowBinding) {
  const { from, to } = wire;
  for (const side of ['from', 'to']) {
    shape(wire[side], `${path}.${side}`, ['node', 'port']);
    check(nodes.has(wire[side].node), `${path}.${side}.node`, 'Unknown node ID', 'E_NODE');
  }
  const a = nodes.get(from.node), b = nodes.get(to.node);
  if (a.def.role === 'inline') {
    check(allowBinding && b.def.key === 'gradient' && from.port === 'value' &&
      to.port === a.node.operation.parameter, path, 'Invalid or protected public binding', 'E_BINDING');
    return true;
  }
  const out = a.def.outputs.find(p => p.key === from.port);
  const input = b.def.inputs.find(p => p.key === to.port);
  check(out, path + '.from.port', 'Unknown output', 'E_PORT');
  check(input, path + '.to.port', 'Unknown input', 'E_PORT');
  check(out.type === input.type, path, `${out.type} cannot feed ${input.type}`, 'E_TYPE');
  return false;
}

function parameters(graph, root, bindings, gradient) {
  const result = [];
  graph.public_parameters.forEach((p, i) => {
    const at = `${root}.public_parameters[${i}]`;
    shape(p, at, ['id', 'name', 'english_name', 'value_type', 'default', 'min', 'max', 'step', 'animatable', 'units']);
    check(bindings.has(p.id) && own(gradientSpec.bindings, p.id), at, 'Missing or repeated binding', 'E_BINDING');
    const spec = gradientSpec.bindings[p.id];
    const value = components(gradient.input_defaults[p.id].value);
    check(p.value_type === spec.type && Array.isArray(p.default) && p.default.length === 4 &&
      value.every((v, j) => p.default[j] === v) && p.animatable === true && p.units === '' &&
      [p.name, p.english_name].every(s => typeof s === 'string' && s.length) &&
      [p.min, p.max, p.step].every(v => Number.isFinite(v) && Number.isFinite(Math.fround(v))) &&
      p.min <= p.max && Math.fround(p.step) > 0, at, 'Invalid public parameter or default', 'E_BINDING');
    result.push({ ...p, numeric_id: spec.id, source: bindings.get(p.id), target: gradient.id });
    bindings.delete(p.id);
  });
  check(!bindings.size, root + '.public_parameters', 'Unpublished parameter wire', 'E_BINDING');
  return result;
}

function validate(doc) {
  check(record(doc), 'document', 'Expected an explicit document');
  const workspace = doc.format === 'local.node-canvas.workspace';
  if (workspace) check(doc.version === 1, 'document.version', 'Expected workspace v1', 'E_VERSION');
  const graph = workspace ? doc.graph : doc, root = workspace ? 'document.graph' : 'document';
  shape(graph, root, ['format', 'format_version', 'id', 'name', 'english_name', 'working_space',
    'alpha_mode', 'nodes', 'connections', 'public_parameters'], ['images']);
  const version = graph.format_version;
  check(graph.format === 'baegraph' && Number.isInteger(version) && version >= 1 && version <= 16,
    root, 'Expected baegraph v1–16', 'E_VERSION');
  check(validId(graph.id) && typeof graph.name === 'string' && typeof graph.english_name === 'string' &&
    (graph.name || graph.english_name) && graph.working_space === 'srgb' && graph.alpha_mode === 'straight' &&
    (!own(graph, 'images') || (record(graph.images) && !Object.keys(graph.images).length)), root, 'Invalid graph header or images');
  check([graph.nodes, graph.connections, graph.public_parameters].every(Array.isArray), root, 'Expected graph arrays');
  check(graph.nodes.length <= 512 && graph.connections.length <= 4096 && graph.public_parameters.length <= 5 &&
    bytes(JSON.stringify(graph)) <= 262144 && bytes(JSON.stringify(doc)) <= 1048576, root, 'Document limit exceeded', 'E_LIMIT');
  const nodes = new Map(), edges = new Map(), bindings = new Map(), outgoing = new Map(), degrees = new Map();
  let gradient, output, slots = 0;
  graph.nodes.forEach((node, i) => {
    const at = `${root}.nodes[${i}]`, info = describe(node, version, at);
    check(!nodes.has(node.id), at + '.id', 'Duplicate node ID', 'E_DUPLICATE');
    nodes.set(node.id, info);
    outgoing.set(node.id, []);
    degrees.set(node.id, 0);
    if (widths.has(info.def.key)) slots++;
    if (info.def.key === 'gradient') {
      check(!gradient, at, 'Multiple gradients', 'E_DUPLICATE');
      gradient = node;
    }
    if (info.def.role === 'sink') {
      check(!output, at, 'Multiple outputs', 'E_DUPLICATE');
      output = node;
    }
  });
  check(output, root + '.nodes', 'Missing color output', 'E_REQUIRED');
  if (workspace) layout(doc, nodes);
  graph.connections.forEach((wire, i) => {
    const at = `${root}.connections[${i}]`;
    shape(wire, at, ['from', 'to']);
    const binding = endpoints(nodes, wire, at, true);
    const { from, to } = wire;
    check(!edges.has(address(to)), at + '.to', 'Occupied input', 'E_DUPLICATE');
    edges.set(address(to), wire);
    if (binding) bindings.set(to.port, from.node);
    outgoing.get(from.node).push(to.node);
    degrees.set(to.node, degrees.get(to.node) + 1);
  });
  const ready = [...nodes.keys()].filter(id => !degrees.get(id));
  for (let i = 0; i < ready.length; i++) {
    for (const id of outgoing.get(ready[i])) {
      degrees.set(id, degrees.get(id) - 1);
      if (!degrees.get(id)) ready.push(id);
    }
  }
  check(ready.length === nodes.size, root + '.connections', 'Directed cycle', 'E_CYCLE');
  for (const { node, def, path } of nodes.values()) {
    for (const input of def.inputs) {
      if (edges.has(address({ node: node.id, port: input.key }))) continue;
      check(input.required === false && def.key === 'uv_mapping', path, 'Missing input ' + input.key, 'E_REQUIRED');
      slots++;
    }
    check(node === output || outgoing.get(node.id).length, path, 'Disconnected node', 'E_UNUSED');
  }
  check(slots <= 220, root + '.nodes', 'Constant slots exceed 220', 'E_LIMIT');
  return { graph, nodes, edges, parameters: parameters(graph, root, bindings, gradient) };
}

function setDefault(state, op, at) {
  const entry = state.nodes.get(op.node);
  check(entry, at + '.node', 'Unknown node ID', 'E_NODE');
  const { node, def } = entry, { key, value } = op;
  check(typeof key === 'string', at + '.key', 'Expected parameter key');
  if (widths.has(def.key) && key === 'value') {
    typed(value, def.key, at + '.value');
    node.operation.value = value;
  } else if (def.key === 'gradient' && key === 'mode') {
    check(gradientSpec.modes.includes(value), at + '.value', 'Unknown gradient mode', 'E_VALUE');
    node.operation.mode = value;
  } else {
    const defaults = def.template.input_defaults;
    check(defaults && own(defaults, key), at + '.key', 'Unknown or protected parameter', 'E_UNKNOWN');
    check(state.graph.format_version >= 2, at, 'Defaults require graph v2', 'E_VERSION');
    const type = defaults[key].type;
    typed(value, type, at + '.value');
    if (def.key === 'gradient') {
      const p = state.graph.public_parameters.find(p => p.id === key);
      if (p) {
        check([].concat(value).every(v => v >= p.min && v <= p.max), at + '.value', 'Outside public range', 'E_VALUE');
        p.default = components(value);
      }
    }
    if (!node.input_defaults) node.input_defaults = {};
    node.input_defaults[key] = { type, value };
  }
}

function applyBatch(state, ops) {
  const { nodes, graph, edges } = state;
  const changed = new Set(), connected = new Set();
  ops.forEach((op, i) => {
    const at = `ops[${i}]`;
    check(record(op), at, 'Expected an operation');
    if (op.op === 'add') {
      shape(op, at, ['op', 'key', 'id', 'position']);
      const def = byKey.get(op.key);
      check(def && def.role === 'palette', at + '.key', 'Unsupported creation key', 'E_UNKNOWN');
      check(graph.format_version >= def.addMin, at, 'Template requires newer graph version', 'E_VERSION');
      check(!nodes.has(op.id), at + '.id', 'Duplicate node ID', 'E_DUPLICATE');
      const node = { ...clone(def.template), id: op.id, position: op.position };
      nodes.set(node.id, describe(node, graph.format_version, at));
      graph.nodes.push(node);
    } else if (op.op === 'set') {
      shape(op, at, ['op', 'node', 'key', 'value']);
      const key = JSON.stringify([op.node, op.key]);
      check(!changed.has(key), at, 'Repeated parameter target', 'E_DUPLICATE');
      setDefault(state, op, at);
      changed.add(key);
    } else if (op.op === 'connect' || op.op === 'disconnect') {
      shape(op, at, ['op', 'from', 'to']);
      endpoints(nodes, op, at, false);
      const key = address(op.to), wire = edges.get(key);
      if (op.op === 'connect') {
        check(!wire && !connected.has(key), at + '.to', 'Occupied or repeated input', 'E_DUPLICATE');
        edges.set(key, { from: op.from, to: op.to });
        connected.add(key);
      } else {
        check(wire && address(wire.from) === address(op.from), at, 'No such connection', 'E_STALE');
        edges.delete(key);
      }
    } else throw new CommandError('E_UNKNOWN', at + '.op', 'Unknown edit operation');
  });
  graph.connections = [...edges.values()];
}

function guarded(request, action) {
  try {
    return action(snapshot(request));
  } catch (err) {
    return { ok: false, error: err instanceof CommandError ? err.detail :
      { code: 'E_JSON', path: '$', message: 'Invalid JSON input or unsupported runtime' } };
  }
}

function runCommand(request, editing) {
  return guarded(request, data => {
    shape(data, '$', editing ? ['document', 'ops'] : ['document']);
    const state = validate(data.document);
    if (!editing) {
      const nodes = [...state.nodes.values()].map(({ node, def }) => ({
        ...node, key: def.key, role: def.role, inputs: clone(def.inputs), outputs: clone(def.outputs),
      }));
      return { ok: true, nodes, parameters: state.parameters, connections: state.graph.connections };
    }
    check(Array.isArray(data.ops) && data.ops.length > 0 && data.ops.length <= 128, 'ops', 'Expected 1–128 operations');
    applyBatch(state, data.ops);
    validate(data.document);
    return { ok: true, document: data.document };
  });
}

export function inspect(request) { return runCommand(request, false); }
export function edit(request) { return runCommand(request, true); }

// Only the shapes recognized by integration/panel-api/panel.js::identify.
// Membership in a shape does not certify an arbitrary graph or the default template.
function compilerShapes(def, version) {
  const shapes = [];
  if (version >= 2 && (def.role === 'inline' || ['uv', 'gradient', 'color_output'].includes(def.key)))
    shapes.push('published_linear_gradient');
  if (['image', 'uv', 'sample_image', 'color_math', 'color_output'].includes(def.key))
    shapes.push('input_invert');
  return { status: shapes.length ? 'conditional' : 'unavailable', shapes };
}

function editableFields(def, version) {
  const op = def.template.operation, fields = [];
  if (widths.has(def.key)) fields.push({ key: 'value', type: def.key, default: op.value });
  if (def.key === 'gradient')
    fields.push({ key: 'mode', type: 'enum', choices: gradientSpec.modes, default: op.mode });
  if (version >= 2) {
    for (const [key, input] of Object.entries(def.template.input_defaults || {})) {
      const field = { key, type: input.type, default: input.value };
      if (def.key === 'gradient') field.public_id_if_bound = gradientSpec.bindings[key].id;
      fields.push(field);
    }
  }
  return fields;
}

function queryType(data, state, endpoint, side, filter) {
  const type = data[filter];
  if (own(data, filter)) check(portTypes.includes(type), filter, 'Unknown port type', 'E_TYPE');
  if (!own(data, endpoint)) return type;
  check(state, 'document', 'An explicit document is required for an endpoint', 'E_REQUIRED');
  const p = data[endpoint];
  shape(p, endpoint, ['node', 'port']);
  const entry = state.nodes.get(p.node);
  check(entry, endpoint + '.node', 'Unknown node ID', 'E_NODE');
  check(entry.def.role !== 'inline' && !(side === 'inputs' && entry.def.key === 'gradient' &&
    typeof p.port === 'string' && own(gradientSpec.bindings, p.port)), endpoint + '.port',
    'Protected public binding', 'E_BINDING');
  const port = entry.def[side].find(q => q.key === p.port);
  check(port, endpoint + '.port', 'Unknown port in this direction', 'E_PORT');
  check(!type || type === port.type, filter, 'Type conflicts with endpoint', 'E_TYPE');
  return port.type;
}

function discoverNodes(data) {
  shape(data, '$', [], ['key', 'input_type', 'output_type', 'format_version', 'creatable',
    'document', 'from', 'to', 'offset', 'limit']);
  if (own(data, 'key')) check(typeof data.key === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(data.key),
    'key', 'Expected one exact catalogue key');
  if (own(data, 'creatable')) check(typeof data.creatable === 'boolean', 'creatable', 'Expected boolean');
  const state = own(data, 'document') ? validate(data.document) : null;
  const version = own(data, 'format_version') ? data.format_version : state ? state.graph.format_version : 16;
  check(Number.isInteger(version) && version >= 1 && version <= 16 &&
    (!state || state.graph.format_version === version), 'format_version', 'Invalid or conflicting graph version', 'E_VERSION');
  const offset = own(data, 'offset') ? data.offset : 0;
  const limit = own(data, 'limit') ? data.limit : 16;
  check(Number.isSafeInteger(offset) && offset >= 0, 'offset', 'Expected non-negative integer');
  check(Number.isInteger(limit) && limit >= 1 && limit <= 32, 'limit', 'Expected 1–32');
  const input = queryType(data, state, 'from', 'outputs', 'input_type');
  const output = queryType(data, state, 'to', 'inputs', 'output_type');
  const hasGradient = state && state.graph.nodes.some(n => n.operation.kind === 'gradient');
  const rows = [];
  for (const d of definitions) {
    if (data.key && d.key !== data.key) continue;
    const inline = d.role === 'inline';
    // The gradient's five required saved defaults and its binding nodes need a v2+ document.
    const readMin = d.key === 'gradient' || inline ? Math.max(d.min, 2) : d.min;
    const readable = version >= readMin;
    const reason = !readable ? 'version' : d.role !== 'palette' ? 'read_only' :
      version < d.addMin ? 'template_version' : d.key === 'gradient' && hasGradient ? 'already_present' :
      state && state.nodes.size >= 512 ? 'node_limit' : null;
    if (own(data, 'creatable') && data.creatable !== (reason === null)) continue;
    const ordinary = side => inline ? [] : d[side].map(p => ({ ...p, ...d.labels[side][p.key] }));
    const inputs = ordinary('inputs'), outputs = ordinary('outputs');
    const matching = (ports, type) => ports.filter(p => !type || p.type === type).map(p => p.key);
    const matches = { inputs: matching(inputs, input), outputs: matching(outputs, output) };
    if ((input && !matches.inputs.length) || (output && !matches.outputs.length)) continue;
    const row = {
      key: d.key, name: d.labels.name, english_name: d.labels.english_name, role: d.role,
      operation: d.template.operation, readable, creatable: reason === null, reason,
      min_version: readMin,
      add_min_version: d.role === 'palette' ? d.addMin : null,
      inputs, outputs, matches, fields: readable ? editableFields(d, version) : [],
      compiler: compilerShapes(d, version),
    };
    if (inline) {
      const key = d.template.operation.parameter;
      row.binding = { source: 'value', target: key, numeric_id: gradientSpec.bindings[key].id,
        type: gradientSpec.bindings[key].type };
    }
    rows.push(row);
  }
  const end = offset + limit;
  return clone({
    ok: true, format_version: version, port_types: portTypes, total: rows.length,
    next_offset: end < rows.length ? end : null, nodes: rows.slice(offset, end),
    ...(data.from ? { from: data.from } : {}),
    ...(data.to ? { to: data.to, occupied_by: state.edges.get(address(data.to))?.from || null } : {}),
  });
}

export function discover(request) { return guarded(request, discoverNodes); }
