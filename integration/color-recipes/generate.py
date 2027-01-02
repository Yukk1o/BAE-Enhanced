"""Assemble the 381.1 source increments from the archived 356, 357.1 and 371.1 inputs."""

import argparse
import difflib
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
UI = "crates/bae-ui-motion/src/node_graph/"
WEB = "76bfa47a1d4623a9a3d06abc3c5024e561806037"
DESKTOP = "9c9b384afb2736d92203f4729bb127080e30b7a7"
OFFLINE = "b8526527407e177021a0883195ce605dbec0753692741af7627cc30128636a4f"
VECTOR = "d6c7f9fe76222a8175e8416f14687dd9c53f6f8f7b627b436243e1eb99aeab15"
TABLE = "04f710b19fe8a288a5579635584bcabc47f49caa7f96b82e4dfa108b5d091f3a"
EXAMPLES = {
    "examples/color-luminance.baegraph": "0a2fa99e48e64db9dab40ccd6eaaee4a6f92a1bbb84e1bbc36cc844fb4b8c8aa",
    "examples/float-color.baegraph": "c439f2090296ddb2a2c73737dc24f5bb077887e7004fda5005fed3c392101c66",
}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def pinned(path, digest):
    data = path.read_bytes()
    if sha(data) != digest:
        raise ValueError(f"Unexpected source bytes: {path}")
    return data


def git(*args):
    return subprocess.check_output(["git", "-C", str(REPO), *args])


def replace_once(source, anchor, replacement):
    if source.count(anchor) != 1:
        raise ValueError(f"Expected one source anchor: {anchor}")
    return source.replace(anchor, replacement, 1)


def rust_recipes(table):
    def literal(value):
        return json.dumps(value, ensure_ascii=False)

    out = ["// Generated from vector356/conversions.json. Do not edit."]
    for recipe in table["recipes"]:
        if recipe["id"] not in ("luminance", "gray"):
            continue
        out += [f"static {recipe['id'].upper()}: Composition = Composition {{", "    parts: &["]
        for index, part in enumerate(recipe["nodes"]):
            role = part["id"]
            column = {"weights": 2, "sum": 3, "opaque": 0, "gray": 1}.get(role, index)
            offset = 235 if role in ("weights", "opaque") else 0
            value = f"Some({literal(json.dumps(part['value']))})" if "value" in part else "None"
            out += [f"        Part {{ id: {literal(role)}, key: {literal(part['key'])},",
                    f"            value: {value}, column: {column}.0, extra_y: {offset}.0 }},"]
        out += ["    ],", "    edges: &["]
        for edge in recipe["connections"]:
            parts = [edge[end][field] for end in ("from", "to") for field in ("node", "port")]
            out.append("        (" + ", ".join(map(literal, parts)) + "),")
        for pin in recipe.get("inputs") or [recipe["input"]]:
            out.append(f'        ("", "", {literal(pin["node"])}, {literal(pin["port"])}),')
        pin = recipe["output"]
        out += ["    ],", f'    output: ({literal(pin["node"])}, {literal(pin["port"])}),', "};", ""]
    return "\n".join(out)


def desktop_sources(root, table):
    ports = root / "端口用途与通道-357.1"
    workspace = root / "工作区与端口菜单-371.1"
    ports_manifest = json.loads(pinned(ports / "sources.json",
        "a659f3edee701d2e7692f15bd98857f0f831890f49cbdd62126a5310dc48b53e"))
    workspace_manifest = json.loads(pinned(workspace / "sources.json",
        "097c99b132d347b43daf324896cdc597dfcbc905a35888b72cfefec7c22c5628"))
    port_files = ports_manifest["patches"]["desktop-menu-after-hints.patch"]["files"]
    before = {}
    for name, folder, records in (
        ("palette.rs", ports, port_files),
        ("actions.rs", ports, port_files),
        ("canvas.rs", workspace, workspace_manifest["files"]),
    ):
        path = UI + name
        before[path] = pinned(folder / "source" / path, records[path]["after"]).decode("utf-8")

    after = before.copy()
    palette = UI + "palette.rs"
    after[palette] = replace_once(after[palette],
        'include!("actions.rs");', 'include!("actions.rs");\ninclude!("composition.rs");')
    after[palette] = replace_once(after[palette], "    target: Option<Socket>,\n",
        "    target: Option<Socket>,\n    composition_stage: u8,\n")
    after[palette] = replace_once(after[palette],
        "        let (up, down, enter) = ui.input_mut(|i| {",
        """        if let (Some((from, true)), Some(to)) = (wire, self.palette.target)
            && self.composition_menu(ui, from, to)
        {
            return;
        }
        let (up, down, enter) = ui.input_mut(|i| {""")
    actions = UI + "actions.rs"
    after[actions] = replace_once(after[actions],
        """        if !RECIPES.iter().any(|r| Some(r.src) == self.graph.port_type(a,true)
            && Some(r.dst) == self.graph.port_type(b,false)) { return false; }
        if a.node == b.node || self.graph.wires.iter().any(|&(_,to)| to == b) {""",
        """        let composition = can_compose(&self.graph, a, b);
        if !composition && !RECIPES.iter().any(|r| Some(r.src) == self.graph.port_type(a,true)
            && Some(r.dst) == self.graph.port_type(b,false)) { return false; }
        if a.node == b.node || (!composition && self.graph.wires.iter().any(|&(_,to)| to == b)) {""")
    canvas = UI + "canvas.rs"
    after[canvas] = replace_once(after[canvas],
        "            if graph.compatible(from, to) {\n",
        "            if graph.compatible(from, to) || palette::can_compose(graph, from, to) {\n")
    after[UI + "composition.rs"] = (HERE / "composition.rs").read_text(encoding="utf-8")
    after[UI + "composition_recipes.rs"] = rust_recipes(table)
    return before, after


def patch(before, after):
    buf = []
    for path, new in after.items():
        old = before.get(path)
        buf.append(f"diff --git a/{path} b/{path}\n")
        if old is None:
            buf.append("new file mode 100644\n")
        buf.extend(difflib.unified_diff(
            (old or "").splitlines(keepends=True), new.splitlines(keepends=True),
            f"a/{path}" if old is not None else "/dev/null", f"b/{path}"))
    return "".join(buf).encode("utf-8")


def write_package(output, files):
    output.mkdir()
    for name, data in sorted(files.items()):
        dest = output / name
        dest.parent.mkdir(exist_ok=True, parents=True)
        dest.write_bytes(data)
    with ZipFile(Path(f"{output}.zip"), "x", ZIP_DEFLATED) as archive:
        for name, data in sorted(files.items()):
            archive.writestr(name, data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--vector", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--web-head", required=True)
    parser.add_argument("--desktop-patch-only", action="store_true")
    args = parser.parse_args()
    if sha(args.vector.read_bytes()) != VECTOR:
        raise ValueError("Expected the original vector356.zip")
    with ZipFile(args.vector) as archive:
        prefix = next(name.removesuffix("conversions.json") for name in archive.namelist()
                      if name.endswith("conversions.json"))
        table = archive.read(prefix + "conversions.json")
        examples = {name: archive.read(prefix + name) for name in EXAMPLES}
    if sha(table) != TABLE or any(sha(data) != EXAMPLES[name] for name, data in examples.items()):
        raise ValueError("Unexpected 356 table or examples")

    before, after = desktop_sources(args.root, json.loads(table))
    desktop_delta = patch(before, after)
    if args.desktop_patch_only:
        with args.output.open("xb") as stream:
            stream.write(desktop_delta)
        return

    web_paths = ("web/app.mjs", "web/board.mjs", "web/node-actions.mjs", "web/editor.mjs")
    web_delta = git("diff", "--binary", WEB, args.web_head, "--", *web_paths)
    files = {
        "desktop-381.1.patch": desktop_delta,
        "web-381.1.patch": web_delta,
        "conversions.json": table,
        **examples,
    }
    for name in ("README.md", "VERIFY.md", "UI-FOLLOWUP.md", "generate.py", "composition.rs"):
        files[name] = (HERE / name).read_bytes()
    for name, data in after.items():
        files["source/desktop/" + name] = data.encode("utf-8")
    for name in web_paths:
        files["source/" + name] = git("show", f"{args.web_head}:{name}")
    files["source/web/conversions.mjs"] = git("show", f"{WEB}:web/conversions.mjs")
    artifacts = {name: sha(data) for name, data in sorted(files.items())}
    head = git("rev-parse", "HEAD").decode().strip()
    manifest = dict(
        version="381.1", branch="Yukk1o/color-recipes-381", head=head,
        commits=git("log", "--reverse", "--format=%H %s", DESKTOP + "..HEAD").decode().splitlines(),
        baseline=dict(desktop_integration=DESKTOP, web=WEB,
                      upstream_desktop="34b2fdc631f15469d34098461787b00bc1e601e0",
                      offline_265_4_sha256=OFFLINE, vector356_sha256=VECTOR),
        desktop={name: dict(before=sha(before[name].encode()) if name in before else None,
                            after=sha(after[name].encode())) for name in after},
        web={name: dict(before=sha(git("show", f"{WEB}:{name}")),
                        after=sha(files["source/" + name])) for name in web_paths},
        artifacts=artifacts, built=False, tested=False, host_started=False,
    )
    files["sources.json"] = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    files["SHA256SUMS.txt"] = "".join(f"{sha(data)}  {name}\n" for name, data in sorted(files.items())).encode()
    write_package(args.output, files)
    print(json.dumps({"head": head, "patches": {name: sha(value) for name, value in files.items()
                         if name.endswith(".patch")}, "zip": sha(Path(f"{args.output}.zip").read_bytes())},
                     indent=2))


if __name__ == "__main__":
    main()
