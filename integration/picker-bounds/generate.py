"""Generate both 387.1 deltas with the archived 381.1 inputs."""

import argparse
import difflib
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
UI = "crates/bae-ui-motion/src/node_graph/"
BASE = "9c8a2151b45e4c9c9b21a859bc300640288d6d31"
RECIPE_PACKAGE = "0caa03871b74cf120def7b121a677150e867ab307b606f698990857dabb856d9"
PORTS_MANIFEST = "a659f3edee701d2e7692f15bd98857f0f831890f49cbdd62126a5310dc48b53e"
WORKSPACE_MANIFEST = "097c99b132d347b43daf324896cdc597dfcbc905a35888b72cfefec7c22c5628"


def sha(value):
    return hashlib.sha256(value).hexdigest()


def pinned(path, digest):
    data = path.read_bytes()
    if sha(data) != digest:
        raise ValueError(f"Source checksum mismatch: {path}")
    return data


def git(*args):
    return subprocess.check_output(["git", "-C", str(REPO), *args])


def one(source, old, new):
    if source.count(old) != 1:
        raise ValueError(f"Missing or ambiguous anchor: {old}")
    return source.replace(old, new, 1)


def slice_out(source, start, end, result):
    i = source.index(start)
    j = source.index(end, i + len(start))
    return source[:i] + result + source[j:]


def palette(source):
    source = one(source, 'include!("composition.rs");', 'include!("composition.rs");\ninclude!("palette_layout.rs");')
    source = one(source, "    purpose: purpose::Filter,", "    purpose: purpose::Filter,\n    purpose_open: bool,")
    source = one(source, "fn add_menu(&mut self, button: &Response)", "fn add_menu(&mut self, button: &Response, area: Rect)")
    source = one(source, "        popup(button).show(|ui| self.node_menu(ui));", """        let id = Popup::default_response_id(button);
        let open = Popup::is_id_open(&button.ctx, id);
        let escape = button.ctx.input(|i| i.key_pressed(Key::Escape));
        if let Some(layout) = PickerLayout::new(area, button.rect, true) {
            layout.attach(popup(button)).show(|ui| self.node_menu(ui, layout));
        } else if open {
            Popup::close_id(&button.ctx, id);
        }
        if open && escape && !Popup::is_id_open(&button.ctx, id) {
            button.request_focus();
        }""")
    source = one(source, """            popup(canvas)
                .open_memory(None)
                .at_position(place.pointer)
                .show(|ui| self.node_menu(ui));""", """            let id = Popup::default_response_id(canvas);
            let escape = canvas.ctx.input(|i| i.key_pressed(Key::Escape));
            let rail = self.palette.target.is_none() && self.palette.change.is_none();
            let anchor = Rect::from_min_max(place.pointer, place.pointer);
            if let Some(layout) = PickerLayout::new(canvas.rect, anchor, rail) {
                layout.attach(popup(canvas).open_memory(None))
                    .show(|ui| self.node_menu(ui, layout));
            } else {
                Popup::close_id(&canvas.ctx, id);
            }
            if escape && !Popup::is_id_open(&canvas.ctx, id) {
                canvas.request_focus();
            }""")
    source = one(source, "fn node_menu(&mut self, ui: &mut Ui)", "fn node_menu(&mut self, ui: &mut Ui, layout: PickerLayout)")
    source = slice_out(source, "        if let Some(i) = self.palette.change {", "        let (up, down, enter)", """        let width = layout.size.x;
        ui.set_width(width);
        ui.set_height(layout.size.y);
        ui.spacing_mut().item_spacing.y = 2.;
        let start = ui.cursor().min;
        let panel = Rect::from_min_size(start, layout.size);
        ui.set_clip_rect(ui.clip_rect().intersect(panel));
        if let Some(i) = self.palette.change {
            picker_scroll(layout.size.y, "channel-type").show(ui, |ui| self.change_channel(ui, i));
            return;
        }
        let bridge = self.palette.target.is_some();
        let sidebar = layout.sidebar;
        let side = sidebar > 0.;
        let compact = layout.size.y < 104.;
        let wire = self.palette.place.and_then(|p| p.wire);
        if self.palette.purpose_open && (side
            || ui.input_mut(|i| i.consume_key(Modifiers::NONE, Key::Escape))) {
            self.palette.purpose_open = false;
            self.palette.focus = true;
        } else if !bridge && self.palette.detail.is_some()
            && ui.input_mut(|i| i.consume_key(Modifiers::NONE, Key::Escape)) {
            self.palette.detail = None;
            self.palette.cursor = self.palette.previous;
            self.palette.focus = true;
        }
        let composition = matches!((wire, self.palette.target), (Some((a, true)), Some(b))
            if can_compose(&self.graph, a, b));
""")
    keys_start = source.index("        let (up, down, enter) = ui.input_mut")
    keys_end = source.index("        let search =", keys_start)
    keys = source[keys_start:keys_end].replace("if ime {",
        "if ime || !search.has_focus() || self.palette.purpose_open || self.palette.composition_stage > 0 {")
    source = source[:keys_start] + source[keys_end:]
    source = one(source, """        let search = bae_ui::widgets::search_field(ui, &mut self.palette.query, width)
            .on_hover_text(tr("Search nodes"));""", """        let narrow = !bridge && !side;
        let (search, toggle_purpose) = picker_search(ui, &mut self.palette.query, width,
            narrow.then_some(self.palette.purpose), compact);
        if toggle_purpose {
            self.palette.purpose_open = !self.palette.purpose_open;
            self.palette.focus = !self.palette.purpose_open;
        }""")
    source = one(source, "        let recipes = matching_recipes", keys + "        let recipes = matching_recipes")
    source = slice_out(source, "        let changed = if bridge {", "        let dimension_changed =", """        let slots = if bridge { Vec::new() } else { choices(&self.graph, wire, "") };
        let top = ui.cursor().min.y;
        let changed = if side {
            let rect = Rect::from_min_size(pos2(start.x, top), vec2(sidebar, panel.bottom() - top));
            let mut rail = ui.new_child(egui::UiBuilder::new().max_rect(rect)
                .layout(egui::Layout::top_down(egui::Align::Min)));
            rail.set_clip_rect(rail.clip_rect().intersect(rect));
            let changed = self.palette.purpose.rail(&mut rail, &rows, sidebar, &slots);
            ui.painter().vline(rect.right() + 7., rect.y_range(), Stroke::new(1., color::DIVIDER));
            changed
        } else {
            false
        };
        self.palette.purpose.select(&mut rows, wire.is_none() && self.palette.query.trim().is_empty());
        let inner_x = if side { start.x + sidebar + 14. } else { start.x };
        let area = Rect::from_min_max(pos2(inner_x, top), pos2(panel.right(), panel.bottom() - 2.));
        if !area.is_positive() {
            return;
        }
        let width = area.width();
        let mut list = ui.new_child(egui::UiBuilder::new().max_rect(area)
            .layout(egui::Layout::top_down(egui::Align::Min)));
        list.set_clip_rect(list.clip_rect().intersect(area));
        if narrow && self.palette.purpose_open {
            let slots = purpose::Filter::list(&slots);
            let matches = purpose::Filter::list(&rows_for_purposes(&self.graph, wire, &self.palette.query));
            let chosen = picker_scroll(area.height(), "purposes").show(&mut list, |ui| {
                let mut chosen = None;
                for (filter, _) in slots {
                    let count = matches.iter().find(|(f, _)| *f == filter).map_or(0, |(_, n)| *n);
                    let caption = format!("{} ({count})", filter.name());
                    let response = ui.add_sized([width, 24.], egui::Button::selectable(
                        filter == self.palette.purpose, &caption).truncate()).on_hover_text(caption);
                    if toggle_purpose && filter == self.palette.purpose {
                        response.request_focus();
                        response.scroll_to_me(None);
                    }
                    if response.clicked() { chosen = Some(filter); }
                }
                chosen
            }).inner;
            if let Some(filter) = chosen {
                self.palette.purpose = filter;
                self.palette.purpose_open = false;
                self.palette.dimension = None;
                self.palette.detail = None;
                self.palette.cursor = 0;
                self.palette.explicit = false;
                self.palette.focus = true;
                ui.ctx().request_repaint();
            }
            ui.advance_cursor_after_rect(area);
            return;
        }
        let moved = ui.input(|i| i.pointer.delta() != Vec2::ZERO);
        if (search.changed() || changed) && !bridge {
            self.palette.detail = None;
        }
        if rows.is_empty() && !composition {
            list.label(tr("No matching nodes"));
            ui.advance_cursor_after_rect(area);
            return;
        }
""")
    source = one(source, """        self.palette.purpose.select(&mut rows, wire.is_none() && self.palette.query.trim().is_empty());""",
        """        let purpose_matches = narrow.then(|| purpose::Filter::list(&rows));
        self.palette.purpose.select(&mut rows, wire.is_none() && self.palette.query.trim().is_empty());""")
    source = one(source,
        "            let matches = purpose::Filter::list(&rows_for_purposes(&self.graph, wire, &self.palette.query));",
        "            let matches = purpose_matches.unwrap_or_default();")
    source = one(source, "        if n == 0 {\n", "        if n == 0 && !composition {\n")
    source = one(source, "        if detail.is_some() && !self.palette.explicit && (up || down) {",
        "        if n > 0 && detail.is_some() && !self.palette.explicit && (up || down) {")
    source = one(source, """        } else {
            self.palette.cursor = (self.palette.cursor + n + usize::from(down) - usize::from(up)) % n;
        }
        let mut action = (enter""", """        } else if n > 0 {
            self.palette.cursor = (self.palette.cursor + n + usize::from(down) - usize::from(up)) % n;
        }
        let mut action = (n > 0 && enter""")
    source = slice_out(source, "        let mut scroll = egui::ScrollArea::vertical()", "        if reset {",
        '        let mut scroll = picker_scroll(list.available_height().max(1.), ("matching-nodes", detail));\n')
    source = one(source, '        scroll.show(&mut list, |ui| {\n            let mut last = "";',
        """        scroll.show(&mut list, |ui| {
            if let (Some((from, true)), Some(to)) = (wire, self.palette.target)
                && self.composition_menu(ui, from, to)
            {
                action = None;
                return;
            }
            let mut last = "";""")
    source = one(source, "                if group != last {", "                if !compact && group != last {")
    return source


def purpose(source):
    source = one(source, "    fn name(self)", "    pub(super) fn name(self)")
    source = one(source, "    fn list(rows:", "    pub(super) fn list(rows:")
    source = slice_out(source, "    pub(super) fn pick(", "            ui.spacing_mut().item_spacing.y = 2.;",
        """    pub(super) fn rail(&mut self, ui: &mut Ui, entries: &[Entry], width: f32, slots: &[Entry]) -> bool {
        let old = *self;
        let filters = Self::list(entries);
""")
    source = slice_out(source, "        } else {\n            let items = filters", "        *self != old", "")
    return source


def desktop_inputs(root):
    recipes = root / "亮度与灰度组合-381.1.zip"
    workspace = root / "工作区与端口菜单-371.1"
    ports = root / "端口用途与通道-357.1"
    pinned(recipes, RECIPE_PACKAGE)
    source = json.loads(pinned(workspace / "sources.json", WORKSPACE_MANIFEST))
    menu = json.loads(pinned(ports / "sources.json", PORTS_MANIFEST))
    chrome, choices = UI + "chrome.rs", UI + "palette/purpose.rs"
    with ZipFile(recipes) as z:
        p = z.read("source/desktop/" + UI + "palette.rs")
    return {
        UI + "palette.rs": p,
        choices: pinned(ports / "source" / choices,
            menu["patches"]["desktop-menu-after-hints.patch"]["files"][choices]["after"]),
        chrome: pinned(workspace / "source" / chrome, source["files"][chrome]["after"]),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--desktop-only", action="store_true")
    args = parser.parse_args()
    before = desktop_inputs(args.root)
    updates = {
        UI + "palette.rs": palette(before[UI + "palette.rs"].decode()),
        UI + "palette/purpose.rs": purpose(before[UI + "palette/purpose.rs"].decode()),
        UI + "chrome.rs": one(before[UI + "chrome.rs"].decode(), "self.add_menu(&add);", "self.add_menu(&add, area);"),
        UI + "palette_layout.rs": (HERE / "palette_layout.rs").read_text(encoding="utf-8"),
    }
    patches = []
    for path, code in updates.items():
        original = before.get(path)
        patches.append(f"diff --git a/{path} b/{path}\n")
        if original is None:
            patches.append("new file mode 100644\n")
        patches.extend(difflib.unified_diff(
            (original or b"").decode().splitlines(keepends=True), code.splitlines(keepends=True),
            f"a/{path}" if original else "/dev/null", f"b/{path}"))
    desktop = "".join(patches).encode()
    if args.desktop_only:
        with args.out.open("xb") as f:
            f.write(desktop)
        return
    head = git("rev-parse", "HEAD").decode().strip()
    web_paths = git("diff", "--name-only", BASE, head, "--", "web").decode().splitlines()
    web = git("diff", "--binary", BASE, head, "--", "web")
    added = set(git("diff", "--name-only", "--diff-filter=A", BASE, head, "--", "web").decode().splitlines())
    files = {"desktop-387.1.patch": desktop, "web-387.1.patch": web}
    files.update({"source/desktop/" + name: code.encode() for name, code in updates.items()})
    files.update({"source/" + name: git("show", f"{head}:{name}") for name in web_paths})
    files.update({name: (HERE / name).read_bytes() for name in
                  ("README.md", "VERIFY.md", "generate.py", "palette_layout.rs")})
    files.update({"aex/canvas.md": git("show", f"{head}:docs/aex/canvas.md"),
                  "aex/index.md": git("show", f"{head}:docs/aex/index.md")})
    manifest = dict(version="387.1", baseline=BASE, desktop_archive_sha256=RECIPE_PACKAGE,
        branch="Yukk1o/picker-bounds-387", head=head,
        commits=git("log", "--reverse", "--format=%H %s", BASE + "..HEAD").decode().splitlines(),
        desktop={p: dict(before=sha(before[p]) if p in before else None, after=sha(code.encode()))
                 for p, code in updates.items()},
        web={p: dict(before=None if p in added else sha(git("show", f"{BASE}:{p}")),
                     after=sha(files["source/" + p])) for p in web_paths},
        artifacts={p: sha(data) for p, data in sorted(files.items())},
        built=False, tested=False, host_started=False)
    files["sources.json"] = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode()
    files["SHA256SUMS.txt"] = "".join(f"{sha(data)}  {p}\n" for p, data in sorted(files.items())).encode()
    args.out.mkdir()
    archive = Path(str(args.out) + ".zip")
    with ZipFile(archive, "x", ZIP_DEFLATED) as z:
        for path, data in sorted(files.items()):
            target = args.out / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            z.writestr(path, data)
    print(head, sha(desktop), sha(web), sha(archive.read_bytes()), sep="\n")


if __name__ == "__main__":
    main()
