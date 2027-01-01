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
const index = {version: "317.1", plugin, upstream: "10e92330e6c6365972e9906b158fe8d5909d07f4",
  base: "3ca1312cc608a2f9172b5048b12f3b708a4f4dfa", examples: []};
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
  index.examples.push({kind, path, sourceSha256: sha(bytes), id,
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
