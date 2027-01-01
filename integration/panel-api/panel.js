// Two explicit graph shapes. Never executes project commands or rewrites source data.
(function (root) {
  "use strict";
  const fail = message => { throw new Error(message); };
  const numeric = n => Number.isFinite(n) && Math.abs(n) <= 1e7;
  const array = (v, n) => Array.isArray(v) && v.length === n && v.every(numeric);
  const attr = id => {
    if (!Number.isInteger(id) || id < 1 || id > 9999999) fail("parameter id");
    return "param:" + String(id).padStart(4, "0");
  };
  function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" ||
        Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k =>
      Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
  }

  const controls = new Map([["a", 1], ["b", 2], ["start", 3], ["end", 4], ["falloff", 5]]);
  function validDefault(type, value) {
    if (type === "color") return array(value, 4) && value.every(x => x >= 0 && x <= 1);
    if (type === "point") return array(value, 2) && value.every(x => Math.abs(x) <= 1e6);
    return type === "float" && numeric(value) && value >= 0.001 && value <= 1000;
  }
  const validId = s => typeof s === "string" && /^[A-Za-z0-9_.-]{1,128}$/.test(s);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function fields(o, allowed, path) {
    if (!o || typeof o !== "object" || Array.isArray(o)) fail("object required at " + path);
    for (const k of Object.keys(o)) if (!allowed.includes(k)) fail("unknown field " + path + "." + k);
  }

  // Index by the actual endpoint pair. A dotted node ID must stay opaque.
  function identify(resources, graph) {
    fields(graph, ["format","format_version","id","name","english_name","working_space",
      "alpha_mode","nodes","connections","public_parameters","images"], "graph");
    if (graph.format !== "baegraph" || !Number.isInteger(graph.format_version) ||
        graph.format_version < 1 || graph.format_version > 16 || !validId(graph.id) ||
        typeof graph.name !== "string" || typeof graph.english_name !== "string" ||
        !(graph.name || graph.english_name) || graph.working_space !== "srgb" ||
        graph.alpha_mode !== "straight" || (own(graph, "images") && !same(graph.images, {})) ||
        !Array.isArray(graph.nodes) || graph.nodes.length > 512 ||
        !Array.isArray(graph.connections) || graph.connections.length > 4096 ||
        !Array.isArray(graph.public_parameters) || graph.public_parameters.length > 5)
      fail("unsupported graph header");
    if (new TextEncoder().encode(JSON.stringify(graph)).length > 256 * 1024) fail("graph size");
    const nodes = new Map(), edges = new Map(), incoming = new Map();
    let output;
    for (const [i, n] of graph.nodes.entries()) {
      fields(n, ["id","version","operation","position","display_name","collapsed","input_defaults"], `nodes[${i}]`);
      if (!validId(n.id) || n.version !== 1 || !array(n.position, 2) ||
          (own(n, "display_name") && typeof n.display_name !== "string") ||
          (own(n, "collapsed") && typeof n.collapsed !== "boolean")) fail("invalid node " + i);
      if (nodes.has(n.id)) fail("duplicate node " + n.id);
      const kind = n.operation?.kind;
      if (kind === "neighborhood_glow") fail("multiple passes required");
      if (kind === "color_output") {
        if (output) fail("ambiguous output");
        output = n;
      }
      if (kind !== "gradient" && own(n, "input_defaults") && !same(n.input_defaults, {}))
        fail("unexpected defaults " + n.id);
      nodes.set(n.id, n);
      edges.set(n.id, []);
    }
    if (!output || !same(output.operation, {kind:"color_output"})) fail("invalid color output");
    const address = (node, port) => JSON.stringify([node, port]);
    for (const [i, wire] of graph.connections.entries()) {
      fields(wire, ["from","to"], `connections[${i}]`);
      for (const side of ["from","to"]) {
        const end = wire[side];
        fields(end, ["node","port"], `connections[${i}].${side}`);
        if (!nodes.has(end.node) || typeof end.port !== "string" || !end.port)
          fail(`dangling endpoint connections[${i}].${side}`);
      }
      const {from, to} = wire;
      const key = address(to.node, to.port);
      if (incoming.has(key)) fail("multiple sources " + key);
      incoming.set(key, from);
      edges.get(from.node).push(to.node);
    }
    const active = new Set(), visited = new Set();
    function visit(id) {
      if (active.has(id)) fail("cycle at " + id);
      if (visited.has(id)) return;
      active.add(id);
      for (const child of edges.get(id)) visit(child);
      active.delete(id);
      visited.add(id);
    }
    for (const id of nodes.keys()) visit(id);

    const roles = {output:output.id}, used = new Set([output.id]);
    function take(dst, port, sourcePort, role, operation) {
      const key = address(dst.id, port);
      const from = incoming.get(key);
      if (!from || from.port !== sourcePort) fail("expected " + sourcePort + " into " + key);
      const src = nodes.get(from.node);
      if (used.has(src.id) || !same(src.operation, operation)) fail("invalid " + role + " at " + key);
      used.add(src.id);
      roles[role] = src.id;
      incoming.delete(key);
      return src;
    }
    const feeder = incoming.get(address(output.id, "color"));
    const gradient = nodes.get(feeder?.node)?.operation?.kind === "gradient";
    const param = [];
    if (gradient) {
      const ramp = take(output, "color", "color", "gradient", {kind:"gradient", mode:"linear"});
      take(ramp, "coordinate", "value", "uv", {kind:"uv"});
      if (graph.format_version < 2 || graph.public_parameters.length !== controls.size)
        fail("linear gradient requires v2+ and all five published controls");
      fields(ramp.input_defaults, [...controls.keys()], ramp.id + ".input_defaults");
      const seen = new Set();
      for (const p of graph.public_parameters) {
        const field = p?.id, disk = controls.get(field);
        if (!disk || seen.has(field)) fail("unknown or duplicate public control " + field);
        seen.add(field);
        take(ramp, field, "value", "public_" + field, {kind:"parameter", parameter:field});
        const ref = resources.gradient.public_parameters.find(x => x.id === field);
        const count = {color:4, vec2:2, float:1}[ref.value_type];
        const v = p.default;
        if (!same(p, {...ref, default:v}) || !array(v, 4) || v.slice(count).some(n => n !== 0) ||
            v.slice(0, count).some(n => n < ref.min || n > ref.max)) fail("public metadata " + field);
        const value = count === 1 ? v[0] : v.slice(0, count);
        if (!same(ramp.input_defaults[field], {type:ref.value_type, value}))
          fail("mismatched default " + ramp.id + "." + field);
        const type = count === 4 ? "color" : count === 2 ? "point" : "float";
        const extra = count === 4 ? {alpha:true} : count === 2 ? {relative:true} :
          {range:[ref.min, ref.max], precision:3};
        param.push({id:disk, key:"p" + disk, name:ref.english_name, type, default:value, ...extra});
      }
    } else {
      if (graph.public_parameters.length) fail("unexpected controls on invert");
      const invert = take(output, "color", "color", "invert", {kind:"color_math", operation:"invert"});
      const sample = take(invert, "color", "color", "sample", {kind:"sample_image", coordinates:"uv"});
      take(sample, "image", "image", "image", {kind:"image", source:"input"});
      take(sample, "coordinate", "value", "uv", {kind:"uv"});
    }
    if (incoming.size) fail("unsupported connection " + incoming.keys().next().value);
    for (const id of nodes.keys()) if (!used.has(id)) fail("unused node " + id);
    return {kind:gradient ? "gradient" : "invert", roles, param};
  }

  function compile(resources, graph, id) {
    if (typeof id !== "string" || !/^g[0-9a-f]{32}$/.test(id)) fail("definition id");
    const {kind, param} = identify(resources, graph);
    return {id, name:resources[kind].english_name, param,
      wgsl:shader(resources, kind === "gradient", null)};
  }

  // Keep prior declaration order on an explicit update. Never infer an update from graph.id.
  function compileUpdate(resources, graph, previous) {
    const next = compile(resources, graph, previous?.id);
    fields(previous, ["id","name","param","wgsl"], "previous");
    if (previous.name !== next.name || previous.wgsl !== next.wgsl ||
        !Array.isArray(previous.param) || previous.param.length !== next.param.length)
      fail("incompatible previous definition");
    const pending = new Map(next.param.map(p => [p.id, p]));
    next.param = previous.param.map(old => {
      const current = pending.get(old?.id);
      if (!current || !validDefault(current.type, old.default) || !same(old, {...current, default:old.default}))
        fail("incompatible previous control " + old?.id);
      pending.delete(old.id);
      return current;
    });
    if (pending.size) fail("incomplete previous controls");
    return next;
  }

  function shader(resources, gradient, args) {
    const body = gradient ? `
    let size = max(vec2f(frame.layer_bounds.max-frame.layer_bounds.min),vec2f(1.0));
    let t = graph_gradient_factor(px.uv,${args?.[2] ?? "params.p3"}/size,${args?.[3] ?? "params.p4"}/size,${args?.[4] ?? "params.p5"},0u);
    return graph_output(mix(${args?.[0] ?? "params.p1"},${args?.[1] ?? "params.p2"},t));` : `
    let s = graph_input(c);
    return graph_output(vec4f(vec3f(1.0)-s.rgb,s.a));`;
    return resources.helpers + "\nfn pixel(c:vec4f,px:BaePixel)->vec4f {" + body + "\n}\n";
  }

  // Values from properties.get in disk-id order. Points are authored in full layer pixels.
  function gradientPort(resources, values) {
    if (!Array.isArray(values) || values.length !== 5) fail("five evaluated values required");
    const literal = n => Number.isInteger(n) ? `${n}.0` : String(n);
    return shader(resources, true, values.map((v, i) => {
      if (i === 4) {
        if (!numeric(v)) fail("falloff");
        return literal(v);
      }
      const count = i < 2 ? 4 : 2;
      if (!array(v, count)) fail("color or point");
      const vec = `vec${count}f(${v.map(literal).join(",")})`;
      return count === 2 ? `bae_from_layer(${vec})` : vec;
    }));
  }

  function newId() {
    const bytes = root.crypto.getRandomValues(new Uint8Array(16));
    return "g" + Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
  }
  // Diagnostic prediction for the pinned upstream only. Always bind the host receipt.
  function predictedMatch(plugin, id) {
    let h = 0xcbf29ce484222325n;
    for (const n of new TextEncoder().encode(plugin + "\0" + id))
      h = BigInt.asUintN(64, (h ^ BigInt(n)) * 0x100000001b3n);
    return "BAE_FX_" + h.toString(16).padStart(16, "0");
  }
  const key = "graph.v1";
  async function readBinding(bae, path) {
    const prim = await bae.query("prim.get", {path});
    const match = prim.attributes?.match_name?.value?.value;
    const data = await bae.store.get(key, path);
    if (!match || data?.version !== 1 || data.path !== path || data.match !== match ||
        !data.owner || !data.definition || !data.digest ||
        !["private", "shared"].includes(data.mode)) fail("unresolved binding " + path);
    return data;
  }

  // Call only on a complete, current project scan. An unknown peer blocks replacement.
  function updatePlan(all, selected, approvedOwners, plugin) {
    const target = all.find(row => row.path === selected);
    if (!target?.match || !target.data || !Array.isArray(approvedOwners)) fail("missing target");
    const peers = all.filter(row => row.match === target.match);
    const {mode, definition, digest} = target.data;
    if (!["private", "shared"].includes(mode) || !digest || !definition ||
        predictedMatch(plugin, definition) !== target.match ||
        (mode === "private" && peers.length !== 1)) fail("fork or resolve ownership");
    const unique = new Set();
    for (const {path, match, data} of peers) {
      if (data?.version !== 1 || data.path !== path || data.match !== match ||
          data.mode !== mode || data.definition !== definition || data.digest !== digest ||
          !data.owner || unique.has(data.owner) || !approvedOwners.includes(data.owner))
        fail("unconfirmed or copied peer " + path);
      unique.add(data.owner);
    }
    if (unique.size !== approvedOwners.length) fail("peer set changed");
    return {definition, paths: peers.map(p => p.path)};
  }

  // One panel, one readback lane. Call before any asynchronous lookup on every transition.
  function monitor(bae, paint) {
    let generation = 0, identity, last;
    function reset() {
      generation++;
      identity = last = undefined;
      paint("empty", null);
    }
    async function request(target, resolveSpec) {
      const ticket = ++generation;
      const names = ["document", "binding", "effect", "source", "stage", "node", "port"];
      if (!names.every(k => typeof target?.[k] === "string" && target[k].length)) {
        reset();
        fail("incomplete preview identity");
      }
      const next = JSON.stringify(names.map(k => target[k]));
      if (identity !== next) last = undefined;
      identity = next;
      paint(last ? "previous" : "waiting", last ?? null);
      try {
        const spec = await resolveSpec();
        if (ticket !== generation) return;
        if (spec.effect !== target.effect || spec.layer != null || spec.comp != null ||
            !Number.isSafeInteger(spec.time) || !["before", "after", "port"].includes(target.stage) ||
            Boolean(spec.before) !== (target.stage !== "after") ||
            Boolean(spec.wgsl) !== (target.stage === "port")) fail("preview source mismatch");
        const image = await bae.frame(spec);
        if (ticket !== generation) return;
        last = image;
        paint("current", image);
      } catch (error) {
        if (ticket === generation) paint(last ? "previous-error" : "error", last ?? null, error);
      }
    }
    return {reset, request};
  }
  root.PanelGraph = Object.freeze({identify, compile, compileUpdate, gradientPort, newId, attr, predictedMatch,
    key, readBinding, updatePlan, monitor});
})(globalThis);
