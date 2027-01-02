"""Assemble the shared part and 392.1 source deltas without installing either."""

import argparse
import difflib
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
BASE = "4c323fc87a421df8d288e53768b10cc5f88bc237"
WEB = "4a366808575c8779d86a19dc42baa13eb23d32ac"
UI = "crates/bae-ui-motion/src/node_graph/"
DESKTOP_ZIP = "8cf0ec0044ae72c302d9ee3bb8621d35e12fec7a9b2f8cc71dc1651e6045cf3c"
WEB_SHARED = {
    "bae-inspector.js": "b94c1ca299dd547bd7ced1ae0bbd9edf9cf747c87c15afe42ac2ae13539a3625",
    "bae-inspector.css": "fb9bd54524beb9faad2fbf0203857a5a47e6fde878eef9e0b01efda7e30135e8",
}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def checked(data, digest, origin):
    if sha(data) != digest:
        raise ValueError(f"Unexpected source bytes: {origin}")
    return data


def git(*args):
    return subprocess.check_output(["git", "-C", str(REPO), *args])


def once(source, old, new):
    if source.count(old) != 1:
        raise ValueError(f"Unexpected source anchor: {old}")
    return source.replace(old, new, 1)


def between(source, start, end, text, offset=0):
    a = source.index(start, offset)
    b = source.index(end, a + len(start))
    return source[:a] + text + source[b:]


def chrome(source):
    source = once(source, "use egui::{Align, Layout, Response, RichText, UiBuilder};",
        'use egui::{Align, Layout, Response, RichText, UiBuilder};\n\ninclude!("inspector_view.rs");')
    source = between(source, "            let mut props = area;", "            let mut side = ui.new_child(", """            let mut props = area;
            let narrow = area.width() < 580.;
            if narrow {
                let height = (area.height() * 0.45).min(240.);
                props.min.y = area.bottom() - height;
                area.max.y = props.top();
                ui.painter().hline(props.x_range(), props.top(), Stroke::new(1., color::SEPARATOR));
            } else {
                props.min.x = area.right() - self.inspector_width(area.width());
                area.max.x = props.left();
                ui.painter().vline(props.left(), props.y_range(), Stroke::new(1., color::SEPARATOR));
            }
""")
    source = between(source, "            let selected = self.selected.last().copied();", "        let (graph, wgsl) = color_edit::preview(&self.color_edit, &self.graph, &self.wgsl);\n        self.monitor.thumbnail", """            let selected = self.selected.last().copied();
            let id = side.id().with("narrow-inspector");
            let mut preview_on = narrow && side.data(|data| data.get_temp::<bool>(id)).unwrap_or(false);
            if narrow {
                side.horizontal(|ui| {
                    ui.selectable_value(&mut preview_on, true, inspector_text("预览", "Preview"));
                    ui.selectable_value(&mut preview_on, false, inspector_text("参数", "Parameters"));
                    if icons::button(ui, Icon::Close, 20., false).clicked() {
                        self.inspector = false;
                    }
                });
                side.data_mut(|data| data.insert_temp(id, preview_on));
            }
            if !narrow || preview_on {
                side.scope(|ui| {
                    let (graph, wgsl) = color_edit::preview(&self.color_edit, &self.graph, &self.wgsl);
                    self.monitor.show(ui, cx, graph, selected, wgsl);
                });
            }
            if !narrow || !preview_on {
                if let Some(i) = self.selected_wgsl() {
                    self.wgsl_properties(&mut side, i);
                } else {
                    egui::ScrollArea::vertical().auto_shrink([false, false])
                        .show(&mut side, |ui| self.properties(ui));
                }
            }
        }
""")
    source = once(source, """        for (row, port) in node.inputs.iter().enumerate().skip(1) {""",
        """        for (row, port) in node.inputs.iter().enumerate() {
            if port == "coordinate" {
                let pin = Socket {node: i, row};
                let from = inspector_source(&self.graph, pin);
                inspector_row(ui, label(port), port, from.as_deref(), true);
                continue;
            }""")
    source = once(source, "            ui.push_id((i, row), |ui| {",
        "            ui.push_id((&node.id, i, row), |ui| {")
    source = between(source, "                        let mut n = f64::from(*field);", "                        });",
        """                        let unit = if port == "rotation" { "°" } else if port == "scale" { "×" } else { "" };
                        inspector_hot_number(ui, field, step, unit);
""")
    source = once(source, "        let gradient = self.graph.plan.and_then(|p| p.gradient);",
        """        let node = self.selected.last().and_then(|&i| self.graph.nodes.get(i));
        let gradient = self.graph.plan.and_then(|p| p.gradient);
        let title = node.map(palette::title).unwrap_or_else(|| tr(if gradient.is_some() {
            "Gradient settings"
        } else {
            "Node settings"
        }).into());""")
    source = between(source, "            ui.label(\n                RichText::new(tr(if mapping", "            ui.with_layout(Layout::right_to_left", """            let full = node.map_or_else(|| title.clone(), |n| format!("{title} · {}", n.id));
            let width = (ui.available_width() - 28.).max(1.);
            ui.add_sized([width, 22.], egui::Label::new(
                RichText::new(&title).font(theme::body()).color(color::TEXT_STRONG),
            ).truncate()).on_hover_text(full);
""")
    source = once(source, """        if let Some(&i) = self.selected.last()
            && let Some(image_graph::Operation::ShapeList { count })""", """        if let Some(&i) = self.selected.last() && !self.graph.editable() {
            ui.weak(inspector_text("只读", "Read only"));
            for (row, key) in self.graph.nodes[i].inputs.iter().enumerate() {
                let from = inspector_source(&self.graph, Socket {node: i, row});
                inspector_row(ui, label(key), key, from.as_deref(), false);
            }
            return;
        }
        if let Some(&i) = self.selected.last()
            && let Some(image_graph::Operation::ShapeList { count })""")
    source = once(source, "            ui.label(palette::title(&self.graph.nodes[i]));\n", "")
    source = between(source, "                    let mut n = f64::from(*v);", "                });",
        "                    inspector_hot_number(ui, v, 0.01, \"\");\n",
        source.index("        if let Some((i, mut values, ty))"))
    source = once(source, """            for (title, v) in channels.iter().zip(&mut values) {
                ui.horizontal(|ui| {
                    ui.label(tr(title));
                    inspector_hot_number(ui, v, 0.01, "");
                });
            }""", """            ui.push_id((&self.graph.nodes[i].id, i), |ui| {
                for (title, v) in channels.iter().zip(&mut values) {
                    ui.horizontal(|ui| {
                        ui.label(tr(title));
                        inspector_hot_number(ui, v, 0.01, "");
                    });
                }
            });""")
    source = once(source, "        let Some((plan, mut g)) = self.graph.plan.and_then(|p| Some((p, p.gradient?))) else {",
        """        if let Some(&i) = self.selected.last()
            && let Some(node) = self.graph.nodes.get(i)
            && node.operation.kind != "gradient"
        {
            for (row, key) in node.inputs.iter().enumerate() {
                let from = inspector_source(&self.graph, Socket {node: i, row});
                inspector_row(ui, label(key), key, from.as_deref(), true);
            }
            if !node.outputs.is_empty() {
                ui.weak(format!("{} · {}", inspector_text("只读输出", "Read-only outputs"), node.outputs.join(" / ")));
            }
            return;
        }
        let Some((plan, mut g)) = self.graph.plan.and_then(|p| Some((p, p.gradient?))) else {""")
    source = once(source, """            } else if let Some(node) = self.selected.last().and_then(|&i| self.graph.nodes.get(i)) {
                ui.label(palette::title(node));
            }""", "            }")
    return source


def wgsl(source):
    source = once(source, """            ControlKind::Angle => {
                ui.add_sized(
                    [ui.available_width(), 22.],
                    egui::DragValue::new(v).suffix("°").speed(0.5),
                );
            }""", """            ControlKind::Angle => {
                let width = ui.available_width();
                if compact {
                    ui.add_sized([width, 22.], egui::DragValue::new(v).suffix("°").speed(0.5));
                } else {
                    chrome::inspector_drag_number(ui, v, width, 0.5, "°");
                }
            }""")
    source = between(source, "                if min < max {\n                    ui.spacing_mut().slider_width", "            }\n        },\n        V::Color", """                let width = ui.available_width().max(1.);
                let field = 124.;
                ui.vertical(|ui| {
                    ui.horizontal_wrapped(|ui| {
                        chrome::inspector_drag_number(ui, v, width.min(field), 0.01, "");
                        if min < max {
                            ui.spacing_mut().slider_width = if width >= field + 72. {
                                (width - field - 10.).max(30.)
                            } else {
                                width
                            };
                            ui.visuals_mut().slider_trailing_fill = true;
                            let response = ui.add(egui::Slider::new(v, min..=max)
                                .show_value(false).clamping(egui::SliderClamping::Edits));
                            if response.dragged() {
                                ui.data_mut(|d| d.insert_temp(id, [min, max]));
                            } else {
                                ui.data_mut(|d| d.remove::<[f32; 2]>(id));
                            }
                        }
                    });
                });
""")
    source = once(source,
        "                ui.add_sized([ui.available_width().clamp(1., 120.), 22.], egui::DragValue::new(x).speed(0.01));",
        "                let width = ui.available_width();\n                chrome::inspector_drag_number(ui, x, width, 0.01, \"\");")
    source = between(source, "    ui.horizontal(|ui| {\n        let (r, _) = ui.allocate_exact_size(vec2(16., 22.)", "    if !linked && p.default.is_some() {", """    ui.horizontal_wrapped(|ui| {
        let (r, _) = ui.allocate_exact_size(vec2(16., 22.), Sense::hover());
        paint::type_mark(ui.painter(), p.ty, r.center(), 1.2, paint::port_tint(p.ty));
        let name = input_name(p, bae_ui::i18n::lang());
        ui.add(egui::Label::new(RichText::new(name).color(color::TEXT_STRONG)).wrap())
            .on_hover_text(format!("{name} · {}", p.key));
        if let Some(source) = source {
            ui.colored_label(color::ACCENT_HOVER, source).on_hover_text(tr("Connected"));
        } else if p.default.is_none() {
            ui.colored_label(paint::WARNING, tr("Wire required"));
        } else {
            let mut public = p.expose.unwrap_or(true);
            if ui.checkbox(&mut public, tr("Expose control"))
                .on_hover_text(tr("Show in Effect Controls when disconnected")).changed() {
                p.expose = Some(public);
            }
        }
    });
""", source.index("fn parameter("))
    source = once(source, """    pub(super) fn wgsl_properties(&mut self, ui: &mut Ui, i: usize) {
        let node = &self.graph.nodes[i];
        if self.wgsl.as_ref().is_none_or(|d| d.id != node.id)""", """    pub(super) fn wgsl_properties(&mut self, ui: &mut Ui, i: usize) {
        let node = &self.graph.nodes[i];
        let title = palette::title(node);
        if self.wgsl.as_ref().is_none_or(|d| d.id != node.id)""")
    source = once(source, "        let check = d.operation().validate_expression();\n        ui.horizontal(|ui| {",
        """        let check = d.operation().validate_expression();
        let narrow = ui.available_width() < 300.;
        ui.horizontal_wrapped(|ui| {""")
    source = once(source, '            ui.strong("WGSL");',
        """            let width = (ui.available_width() * if narrow { 0.55 } else { 0.5 }).max(1.);
            ui.add_sized([width, 22.], egui::Label::new(RichText::new(&title).strong()).truncate())
                .on_hover_text(format!("{title} · {}", node.id));
            if narrow && ui.small_button(tr(if d.settings { "Parameters" } else { "Control settings" })).clicked() {
                d.settings = !d.settings;
            }""")
    tab_start = """        ui.horizontal(|ui| {
            let w = (ui.available_width() - ui.spacing().item_spacing.x) * 0.5;
            for (settings, name) in [(false, "Parameters"), (true, "Control settings")] {"""
    start_tabs = source.index(tab_start)
    end_tabs = source.index("        ui.separator();\n        if let Err(e) = &check {", start_tabs)
    tabs = source[start_tabs:end_tabs].splitlines(keepends=True)
    source = (source[:start_tabs] + "        if !narrow {\n"
              + "".join("    " + line for line in tabs) + "        }\n" + source[end_tabs:])
    source = once(source, """        if let Err(e) = &check {
            ui.colored_label(Color32::LIGHT_RED, e);
        } else if !d.error.is_empty() {
            ui.colored_label(Color32::LIGHT_RED, &d.error);
        }""", """        let error = check.as_ref().err().map(ToString::to_string)
            .or_else(|| (!d.error.is_empty()).then(|| d.error.clone()));
        if let Some(detail) = error.as_deref() {
            if detail.contains("invalid WGSL default, range or control metadata") {
                ui.colored_label(Color32::LIGHT_RED, chrome::inspector_text(
                    "默认值不符合该端口的范围或控件设置", "Check the default, range and control settings",
                )).on_hover_text(detail);
            } else {
                ui.colored_label(Color32::LIGHT_RED, detail);
            }
        }""")
    return source


def inputs(root):
    archive = root / "添加节点菜单边界-387.1.zip"
    checked(archive.read_bytes(), DESKTOP_ZIP, archive)
    with ZipFile(archive) as z:
        c = z.read("source/desktop/" + UI + "chrome.rs")
    g = root / "端口用途与通道-357.1" / "source" / (UI + "wgsl.rs")
    return {
        UI + "chrome.rs": checked(c, "aaa701b5ff873f0b476e171f4e70ce348906e891cf8335eb15386c9b3a39b611", "387.1 chrome.rs"),
        UI + "wgsl.rs": checked(g.read_bytes(), "c7324ea7ab71e228ffe6391b7d606b595eba7f62ebb3de8e59d2729023987193", g),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--desktop-only", action="store_true")
    args = parser.parse_args()
    before = inputs(args.root)
    after = {
        UI + "chrome.rs": chrome(before[UI + "chrome.rs"].decode()),
        UI + "wgsl.rs": wgsl(before[UI + "wgsl.rs"].decode()),
        UI + "inspector_view.rs": (HERE / "desktop_inspector.rs").read_text(encoding="utf-8"),
    }
    hunks = []
    for path, body in after.items():
        original = before.get(path)
        hunks.append(f"diff --git a/{path} b/{path}\n")
        if original is None:
            hunks.append("new file mode 100644\n")
        hunks.extend(difflib.unified_diff((original or b"").decode().splitlines(keepends=True),
            body.splitlines(keepends=True), f"a/{path}" if original else "/dev/null", f"b/{path}"))
    desktop = "".join(hunks).encode()
    if args.desktop_only:
        with args.output.open("xb") as f:
            f.write(desktop)
        return

    web_paths = git("diff", "--name-only", BASE, WEB, "--", "web").decode().splitlines()
    added = set(git("diff", "--name-only", "--diff-filter=A", BASE, WEB, "--", "web").decode().splitlines())
    files = {"desktop-392.1.patch": desktop, "web-392.1.patch": git("diff", "--binary", BASE, WEB, "--", "web")}
    for name, digest in WEB_SHARED.items():
        files["shared/" + name] = checked(git("show", f"{WEB}:web/{name}"), digest, name)
    files["shared/LICENSE"] = git("show", f"{WEB}:LICENSE")
    files["shared/INTERFACE.md"] = git("show", f"{WEB}:integration/shared-inspector/INTERFACE.md")
    files.update({"source/desktop/" + p: body.encode() for p, body in after.items()})
    files.update({"source/" + p: git("show", f"{WEB}:{p}") for p in web_paths})
    for name in ("README.md", "VERIFY.md", "EVIDENCE.md", "generate.py", "desktop_inspector.rs"):
        files[name] = (HERE / name).read_bytes()
    upstream = args.root / "节点图离线安装与回退-265.5" / "BAE-node-graphs-offline-265.5.zip"
    checked(upstream.read_bytes(), "0df2c56395955265cb695f861f8ad1e10d1b302ae391529a3fd00f39ad5bf15c", upstream)
    with ZipFile(upstream) as z:
        files["examples/independent-axes.baegraph"] = z.read("inputs/371.1/examples/independent-axes.baegraph")
    head = git("rev-parse", "HEAD").decode().strip()
    m = dict(version="392.1", baseline=BASE, head=head, branch="Yukk1o/inspector-readability-392",
        commits=git("log", "--reverse", "--format=%H %s", BASE + "..HEAD").decode().splitlines(),
        shared=dict(version="1.0.0", license="Apache-2.0", origin="Yukk1o/BAE-Enhanced",
                    source_commit=WEB, files=WEB_SHARED),
        desktop={p: dict(before=sha(before[p]) if p in before else None, after=sha(body.encode()))
                 for p, body in after.items()},
        web={p: dict(before=None if p in added else sha(git("show", f"{BASE}:{p}")),
                     after=sha(files["source/" + p])) for p in web_paths},
        artifacts={p: sha(data) for p, data in sorted(files.items())},
        built=False, tested=False, host_started=False)
    files["sources.json"] = (json.dumps(m, indent=2, ensure_ascii=False) + "\n").encode()
    files["SHA256SUMS.txt"] = "".join(f"{sha(data)}  {p}\n" for p, data in sorted(files.items())).encode()
    args.output.mkdir(exist_ok=True)
    for path, data in files.items():
        target = args.output / path
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            checked(target.read_bytes(), sha(data), target)
        else:
            with target.open("xb") as f:
                f.write(data)
    archive = Path(str(args.output) + ".zip")
    with ZipFile(archive, "x", ZIP_DEFLATED) as z:
        for name, data in sorted(files.items()):
            z.writestr(name, data)
    print(head, sha(desktop), sha(files["web-392.1.patch"]), sha(archive.read_bytes()), sep="\n")


if __name__ == "__main__":
    main()
