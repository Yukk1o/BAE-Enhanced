// Offline packaging only. No host, compiler process, network or project access.
import {readFileSync, writeFileSync, mkdirSync, copyFileSync} from "node:fs";
import {resolve, join} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import "./panel.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../..");
if (!process.argv[2]) throw Error("node integration/panel-api/generate.mjs NEW_DIRECTORY");
const out = resolve(process.argv[2]);
mkdirSync(out);
const put = (name, text) => writeFileSync(join(out, name), text, {flag: "wx"});
const json = (name, object) => put(name, JSON.stringify(object, null, 2) + "\n");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const source = file => readFileSync(join(root, file));
const resources = {
  helpers: ["src/math.wgsl", "src/plugin.wgsl"].map(f =>
    source(f).toString("utf8").replace(/\r\n/g, "\n")).join("\n")
};
const plugin = "local.tools.node-graph";
const index = {version: "326.1", plugin, upstream: "10e92330e6c6365972e9906b158fe8d5909d07f4",
  base: "352c4d68f1730df4433120a461e1b8ea2e99f7a5", examples: [], reject: []};
const clone = o => JSON.parse(JSON.stringify(o));
function handBuilt(graph, kind) {
  const g = clone(graph);
  Object.assign(g, {format_version:16, id:"image_graph", name:"图像节点图", english_name:"Image Graph", images:{}});
  const ids = new Map(g.nodes.map((n, i) => [n.id, `tile.${i+1}`]));
  for (const [i, n] of g.nodes.entries()) {
    n.id = ids.get(n.id);
    n.display_name = i < 2 ? "同名卡片" : `编辑 ${i+1}`;
    n.collapsed = i === 0;
    n.position = [n.position[0] - 137, n.position[1] + 53 + i*24];
  }
  for (const w of g.connections) for (const end of [w.from,w.to]) end.node = ids.get(end.node);
  g.connections.reverse();
  g.nodes.reverse();
  if (kind === "gradient") {
    const byKey = new Map(g.public_parameters.map(p => [p.id,p]));
    g.public_parameters = ["falloff","b","end","a","start"].map(k => byKey.get(k));
  }
  return g;
}
function reject(graph, name, expected, edit) {
  const copy = clone(graph);
  edit(copy);
  const file = "reject-" + name + ".baegraph";
  json(file, copy);
  index.reject.push({file, expected});
}
for (const [kind, path, suffix] of [
  ["gradient", "examples/published-gradient.baegraph", "1"],
  ["invert", "assets/node-graphs/image-invert.baegraph", "2"]
]) {
  const bytes = source(path);
  const graph = resources[kind] = JSON.parse(bytes.toString("utf8"));
  const id = "g" + suffix.repeat(32); // fixture only, never the production allocator
  const spec = globalThis.PanelGraph.compile(resources, graph, id);
  const port = kind === "gradient" ?
    globalThis.PanelGraph.gradientPort(resources,
      spec.param.map(p => p.type === "point" ? [p.default[0]*1920, p.default[1]*1080] : p.default))
    : spec.wgsl;
  put(kind + ".baegraph", bytes);
  json(kind + ".definition.json", spec);
  put(kind + ".pixel.wgsl", spec.wgsl);
  put(kind + ".port.wgsl", port);
  const hand = handBuilt(graph, kind);
  const {roles} = globalThis.PanelGraph.identify(resources, hand);
  const fresh = globalThis.PanelGraph.compile(resources, hand, "g" + (kind === "gradient" ? "3" : "4").repeat(32));
  const update = globalThis.PanelGraph.compileUpdate(resources, hand, spec);
  json(kind + ".hand.baegraph", hand);
  json(kind + ".hand.definition.json", fresh);
  json(kind + ".update.definition.json", update);
  if (kind === "gradient") {
    json("gradient.workspace.json", {format:"local.node-canvas.workspace",version:1,graph:hand,
      groups:[{name:"颜色与坐标",ids:[roles.uv,roles.gradient],closed:true,
        inputs:[{node:roles.gradient,port:"coordinate",name:"内部坐标"}],
        outputs:[{node:roles.gradient,port:"color",name:"颜色结果"},{node:roles.uv,port:"value",name:"坐标"}]}],
      folds:[roles.uv], extraNote:"保留工作区原文"});
    reject(hand,"duplicate-id","duplicate node",g => { g.nodes[1].id = g.nodes[0].id; });
    reject(hand,"duplicate-edge","multiple sources",g => g.connections.push(clone(g.connections[0])));
    reject(hand,"swapped-colors","invalid public_",g => {
      const a = g.connections.find(w => w.to.port === "a"), b = g.connections.find(w => w.to.port === "b");
      [a.from,b.from] = [b.from,a.from];
    });
    reject(hand,"wrong-default","mismatched default",g => { g.public_parameters[0].default[0] = 2; });
    reject(hand,"missing-binding","expected value",g => { g.connections = g.connections.filter(w => w.to.port !== "b"); });
    reject(hand,"duplicate-public","unknown or duplicate public control",g => {
      g.public_parameters[1] = clone(g.public_parameters[0]);
    });
    reject(hand,"unknown-semantic","invalid gradient",g => {
      g.nodes.find(n => n.id === roles.gradient).operation.extension = "other";
    });
    reject(hand,"two-outputs","ambiguous output",g => {
      g.nodes.push({...g.nodes.find(n => n.id === roles.output), id:"second"});
    });
  } else {
    reject(hand,"cycle","cycle at",g => {
      g.connections.push({from:{node:roles.invert,port:"color"},to:{node:roles.uv,port:"loop"}});
    });
    reject(hand,"dangling","dangling endpoint",g => { g.connections[0].from.node = "absent"; });
    reject(hand,"wrong-port","expected image",g => {
      g.connections.find(w => w.to.port === "image").from.port = "color";
    });
    reject(hand,"resample","invalid sample",g => {
      g.nodes.find(n => n.id === roles.sample).operation.coordinates = "pixels";
    });
    reject(hand,"spare","unused node",g => {
      g.nodes.push({id:"unused",version:1,position:[0,0],operation:{kind:"uv"}});
    });
  }
  index.examples.push({kind, path, sourceSha256: sha(bytes), id,
    hand:{file:kind+".hand.baegraph", roles, definition:kind+".hand.definition.json",
      port:{node:roles[kind],port:"color"}, newParamIds:fresh.param.map(p => p.id),
      update:kind+".update.definition.json", updateParamIds:update.param.map(p => p.id)},
    predictedMatch: globalThis.PanelGraph.predictedMatch(plugin, id),
    definitionFile: kind + ".definition.json", shaderSha256: sha(spec.wgsl),
    port: kind === "gradient" ? "gradient.color" : "invert.color",
    portSnapshotSize: [1920, 1080], portSha256: sha(port),
    params: spec.param.map(p => ({
      publicId: ["a","b","start","end","falloff"][p.id-1],
      attr: globalThis.PanelGraph.attr(p.id), ...p
    }))});
}
json("mapping.json", index);
put("resources.js", "globalThis.PanelExamples = " + JSON.stringify(resources) + ";\n");
for (const name of ["panel.js", "generate.mjs", "README.md", "VERIFY.md"])
  copyFileSync(join(here, name), join(out, name));
