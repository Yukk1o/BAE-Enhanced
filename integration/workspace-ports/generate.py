"""Produce the detached-layout delta on the LF desktop with both port features."""
import argparse
import difflib
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "node-picker"))
from package import OFFLINE_SHA, overlay, sha

BASE = "crates/bae-ui-motion/src/node_graph"
PANEL, CHROME, EDITOR, CANVAS = (BASE + suffix for suffix in
                                 (".rs", "/chrome.rs", "/effect_nodes.rs", "/canvas.rs"))
SHARED = (PANEL, CHROME, EDITOR, CANVAS)
PATCH = "workspace-after-ports.patch"


def pinned(path, digest):
    data = path.read_bytes()
    if sha(data) != digest:
        raise ValueError(f"Unexpected source bytes: {path}")
    return data


def recover(files, diff):
    for block in re.split(r"(?m)^diff --git ", diff.decode()):
        path = re.search(r"(?m)^\+\+\+ b/(\S+)$", block)
        if path and path[1] in files:
            files[path[1]] = overlay(files[path[1]], block)


def sources(root):
    old = root / "节点工作区往返-297.1"
    ports = root / "端口用途与通道-357.1"
    legacy = json.loads(pinned(old / "sources.json",
        "0e201595fe41ed456eec19621b2d1e0e9aea7f713abd24263c0d1cc19b7da20f"))
    menu = json.loads(pinned(ports / "sources.json",
        "a659f3edee701d2e7692f15bd98857f0f831890f49cbdd62126a5310dc48b53e"))
    records = legacy["desktop_files"]
    base = {k: "" for k in records}
    route = []
    archive = root / "节点图离线安装与回退-265.3/BAE-node-graphs-offline-265.3.zip"
    pinned(archive, OFFLINE_SHA)
    with ZipFile(archive) as z:
        for item in legacy["patches"]:
            data = z.read(item["path"])
            if sha(data) != item["sha256"]:
                raise ValueError(item["path"])
            recover(base, data)
            route.append(item)
    # Recover the older implementation separately. Its patch never sees the new menu.
    prior = base.copy()
    old_patch = pinned(old / "workspace-desktop.patch",
        "c934a484924fd4d3ebcf1c94663f78709416093d0ff87e048f6cc30d8a776347")
    recover(prior, old_patch)
    for k, record in records.items():
        if record["before"] is None:
            del base[k]
        elif sha(base[k].encode()) != record["before"]:
            raise ValueError(f"Missing LF base: {k}")
        if sha(prior[k].encode()) != record["after"]:
            raise ValueError(f"Missing workspace source: {k}")
    for folder, name in (("添加节点弹窗-342.1", "desktop-picker.patch"),
                         ("节点颜色与透明度-347.1", "desktop-color.patch"),
                         (ports.name, "desktop-hints.patch"),
                         (ports.name, "desktop-menu-after-hints.patch")):
        digest = (menu["patches"][name]["sha256"] if name in menu["patches"]
                  else menu["input_sha256"][name])
        data = pinned(root / folder / name, digest)
        recover(base, data)
        route.append(dict(path=f"{folder}/{name}", sha256=digest))
    for k in base:
        if k in SHARED:
            pinned(ports / "source" / k, sha(base[k].encode()))
        elif sha(base[k].encode()) != records[k]["before"]:
            raise ValueError(f"Additional shared file needs reconciliation: {k}")
    info = dict(version="371.1", upstream=legacy["upstream"], offline_sha256=OFFLINE_SHA,
                apply_before=route, ports_head=menu["head"], shared_files=list(SHARED),
                workspace_source_only={"297.1/workspace-desktop.patch": sha(old_patch)},
                test_only={"309.1/purpose-search-test.patch":
                    "cf216469494e8127f879406e3c0af14d679ae55baabf471bf6194963a3d0ed61"},
                tested=False)
    return base, prior, info


def integrate(base, prior):
    result = prior.copy()
    result.update({k: base[k] for k in SHARED})

    def replace(path, old, new, count=1):
        if result[path].count(old) != count:
            raise ValueError(f"Missing or ambiguous edit in {path}: {old}")
        result[path] = result[path].replace(old, new)

    def reuse(path, start, end):
        src = prior[path]
        block = src[src.index(start):src.index(end, src.index(start))]
        replace(path, end, block + end)

    replace(PANEL, "mod chrome;", "mod chrome;\nmod workspace;")
    reuse(PANEL, '    ("Import Workspace...",', '    ("Preview and node settings",')
    replace(PANEL, "struct GraphPanel {", "struct GraphPanel {\n    workspace: Option<workspace::Session>,")
    replace(PANEL, "            folded: HashSet::new(),", "            workspace: None,\n            folded: HashSet::new(),")
    replace(PANEL, "if self.color_edit.is_some() || self.effects.busy() {",
            "if self.workspace.is_some() || self.color_edit.is_some() || self.effects.busy() {")
    reuse(PANEL, "        if let Some(copy) = &mut self.workspace {", "        let (image, effect) = {")
    replace(PANEL, "        self.layout(ui, cx);", """        self.layout(ui, cx);
        if self.workspace.is_some() {
            ui.ctx().request_repaint();
            return;
        }""")
    reuse(EDITOR, "    pub(super) fn enter_workspace(", "    pub(super) fn detach(&mut self) {")

    replace(CHROME, "                self.open(cx);\n            }\n            self.effects.menu(ui, cx);",
            """                self.open(cx);
            }
            if self.drag.is_none() && self.palette.place.is_none()
                && self.color_edit.is_none() && !self.effects.busy()
            {
                self.workspace_menu(ui, cx);
                if self.workspace.is_some() {
                    return;
                }
            }
            self.effects.menu(ui, cx);""")
    replace(CHROME, "        });\n        if self.graph.editable() {\n            if w > 380.0 {",
            """        });
        if self.workspace.is_some() {
            return;
        }
        if self.graph.editable() {
            if w > 380.0 {""")
    replace(CHROME, "self.toolbar(&mut toolbar, cx, area);\n        if !area.is_positive() {",
            "self.toolbar(&mut toolbar, cx, area);\n        if self.workspace.is_some() || !area.is_positive() {")

    def canvas(old, new, count=1):
        replace(CANVAS, old, new, count)

    canvas("        let frame = self.project_frame(cx.as_deref());",
           """        let layout_copy = self.effects.is_layout_copy();
        let frame = self.project_frame(cx.as_deref());""")
    canvas("if let Hit::Control(i) = hovered && i < frame.count",
           "if !layout_copy && let Hit::Control(i) = hovered && i < frame.count")
    canvas("                    if let Some(cx) = cx.as_deref_mut() {\n                        self.click_port(",
           """                    if layout_copy {
                        self.choose_card(&frame, s.node, extend);
                    } else if let Some(cx) = cx.as_deref_mut() {
                        self.click_port(""")
    canvas("        if canvas.secondary_clicked()", "        if !layout_copy && canvas.secondary_clicked()", 3)
    canvas("        if let Hit::Node(i) = hovered\n            && i < frame.count",
           "        if !layout_copy && let Hit::Node(i) = hovered\n            && i < frame.count", 2)
    canvas("if let Hit::Handle(_, index) = hovered {", "if !layout_copy && let Hit::Handle(_, index) = hovered {")
    canvas("            && !matches!(target, Hit::Control(_) | Hit::Fold(_))",
           """            && !matches!(target, Hit::Control(_) | Hit::Fold(_))
            && !(layout_copy && matches!(target, Hit::Port(..) | Hit::Handle(..)))""")
    canvas("                    if i < frame.count\n                        && combined.len() == 1",
           "                    if !layout_copy && i < frame.count\n                        && combined.len() == 1")
    canvas("Some(Drag::Move(i, _)) if i < frame.count && combined.len() == 1",
           "Some(Drag::Move(i, _)) if !layout_copy && i < frame.count && combined.len() == 1")
    canvas("if hot && self.drag.is_none() {\n                if constant.is_some() {",
           "if !layout_copy && hot && self.drag.is_none() {\n                if constant.is_some() {")
    canvas("if hovered == Hit::Control(i)", "if !layout_copy && hovered == Hit::Control(i)", 2)
    canvas("                    if covered\n                        || matches!(",
           "                    if layout_copy || covered\n                        || matches!(")
    canvas("                            covered || self.drag.is_some(),",
           "                            layout_copy || covered || self.drag.is_some(),")
    # Proxy ports resolve to a graph socket. Never describe a host action in this view.
    canvas("            if side && frame.image_output(pin) {",
           """            if layout_copy {
                if let Some(node) = self.graph.nodes.get(pin.node) {
                    let ports = if side { &node.outputs } else { &node.inputs };
                    if let Some(key) = ports.get(pin.row) {
                        let role = usage(&self.graph, pin, side).map_or(key.as_str(), |(_, text)| text);
                        let warning = self.graph.wires.iter().find_map(|&(a, b)| {
                            (if side { a == pin } else { b == pin })
                                .then(|| conflict(&self.graph, a, b)).flatten()
                        });
                        canvas.clone().on_hover_text(format!(
                            "{} · {}.{} · {}{}",
                            frame.type_caption(&self.graph, pin, side, role), node.id, key,
                            tr("Layout copy"), warning.map(|w| format!("\\n⚠ {w}")).unwrap_or_default()
                        ));
                    }
                }
            } else if side && frame.image_output(pin) {""")
    canvas("if hot && self.drag.is_none() && (output || !frame.occupied(s)) {",
           "if !layout_copy && hot && self.drag.is_none() && (output || !frame.occupied(s)) {")
    canvas("        if let Some((i, target, rgba, rect)) = pick_color {",
           """        // The layout session owns positions and groups only.
        if layout_copy {
            return;
        }
        if let Some((i, target, rgba, rect)) = pick_color {""")
    return result


def generate(root, out):
    if out.exists() or Path(str(out) + ".zip").exists():
        raise FileExistsError(out)
    base, prior, info = sources(root)
    files = integrate(base, prior)
    chunks, records = [], {}
    for name, text in sorted(files.items()):
        before = base.get(name, "")
        records[name] = dict(before=sha(before.encode()) if name in base else None,
                             after=sha(text.encode()), reused_297=text == prior[name])
        chunks.append(f"diff --git a/{name} b/{name}\n")
        if name not in base:
            chunks.append("new file mode 100644\n")
        chunks.extend(difflib.unified_diff(before.splitlines(True), text.splitlines(True),
                      "a/" + name if name in base else "/dev/null", "b/" + name))
    patch = "".join(chunks).encode()
    info.update(files=records, patch=dict(path=PATCH, sha256=sha(patch)))
    out.mkdir()
    for name, text in files.items():
        path = out / "source" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode())
    (out / PATCH).write_bytes(patch)
    (out / "desktop.json").write_bytes((json.dumps(info, ensure_ascii=False, indent=2) + "\n").encode())
    print(PATCH, sha(patch))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    generate(args.root, args.out)
