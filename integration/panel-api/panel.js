// Browser helper for the two bundled examples. Never executes project commands.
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

  // Build from trusted package resources only. Imported documents supply data, never code.
  function compile(resources, graph, id) {
    if (!/^g[0-9a-f]{32}$/.test(id) || typeof id !== "string") fail("definition id");
    if (graph?.nodes?.some(n => n.operation?.kind === "neighborhood_glow"))
      fail("multiple passes required");
    const gradient = graph?.id === "published_gradient";
    const reference = gradient ? resources.gradient : resources.invert;
    const expected = JSON.parse(JSON.stringify(reference));
    const param = [];
    if (gradient) {
      const defaults = expected.nodes.find(n => n.id === "gradient").input_defaults;
      const fields = ["a", "b", "start", "end", "falloff"];
      for (const [i, field] of fields.entries()) {
        const p = expected.public_parameters.find(x => x.id === field);
        const value = graph.public_parameters.find(x => x.id === field)?.default;
        const count = [4, 4, 2, 2, 1][i];
        if (!array(value, 4) || value.slice(count).some(n => n !== 0) ||
            value.slice(0, count).some(n => n < p.min || n > p.max)) fail("default " + field);
        p.default = value.slice();
        defaults[field].value = count === 1 ? value[0] : value.slice(0, count);
        const type = count === 4 ? "color" : count === 2 ? "point" : "float";
        const extra = count === 4 ? {alpha: true} : count === 2 ? {relative: true} :
          {range: [p.min, p.max], precision: 3};
        param.push({id: i + 1, key: "p" + (i + 1), name: p.english_name, type,
          default: defaults[field].value, ...extra});
      }
    }
    for (const [i, node] of expected.nodes.entries()) {
      const xy = graph?.nodes?.[i]?.position;
      if (!array(xy, 2)) fail("position " + node.id);
      node.position = xy;
    }
    if (!same(expected, graph)) fail("unsupported document or mismatched public defaults");
    return {id, name: expected.english_name, param,
      wgsl: shader(resources, gradient, null)};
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
  root.PanelGraph = Object.freeze({compile, gradientPort, newId, attr, predictedMatch,
    key, readBinding, updatePlan, monitor});
})(globalThis);
