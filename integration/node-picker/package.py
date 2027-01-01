"""Generate the desktop and web deltas without a desktop checkout or a build."""
import argparse
import difflib
import hashlib
import json
from pathlib import Path
import re
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WEB_BASE = "49e059bd789b3958230a213af684153e6c808bfa"
OFFLINE_SHA = "112cf6b9a0644130a617490f759e7afa95522764287d29a47062c21a51d138dd"
MENU = "crates/bae-ui-motion/src/node_graph/palette.rs"
PURPOSE = "crates/bae-ui-motion/src/node_graph/palette/purpose.rs"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(*args):
    return subprocess.check_output(["git", "-C", str(ROOT), *args])


def overlay(source, patch):
    """Reconstruct the two files introduced in 200.1, using exact hunk positions."""
    lines = source.splitlines(keepends=True)
    hunks = re.split(r"(?m)^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@[^\n]*\n", patch)
    cursor, result = 0, []
    for start, body in zip(hunks[1::2], hunks[2::2]):
        at = max(0, int(start) - 1)
        if at < cursor:
            raise ValueError("Overlapping input hunks")
        result.extend(lines[cursor:at])
        cursor = at
        for line in body.splitlines(keepends=True):
            if line[0] in " -":
                if lines[cursor] != line[1:]:
                    raise ValueError(f"Unexpected original line {cursor+1}")
                cursor += 1
            if line[0] in " +":
                result.append(line[1:])
    return "".join(result + lines[cursor:])


def sources(archive):
    if sha(archive.read_bytes()) != OFFLINE_SHA:
        raise ValueError("Expected BAE-node-graphs-offline-265.3.zip")
    files = {MENU: "", PURPOSE: ""}
    with ZipFile(archive) as z:
        manifest = json.loads(z.read("manifest.json"))
        route = manifest["routes"]["glow_bands"]["apply"]
        for release in route:
            patch = z.read(manifest["releases"][release]["patch"]).decode()
            for diff in re.split(r"(?m)^diff --git ", patch):
                path = re.search(r"(?m)^\+\+\+ b/(\S+)$", diff)
                if path and path[1] in files:
                    files[path[1]] = overlay(files[path[1]], diff)
    return files, route, manifest["upstream"]["commit"]


def revise(files):
    def change(path, before, after):
        if files[path].count(before) != 1:
            raise ValueError(f"Missing or ambiguous source in {path}: {before}")
        files[path] = files[path].replace(before, after)

    # Always reserve the ordinary results area, even when choices() is empty.
    change(MENU, '''        if rows.is_empty() {
            ui.label(tr("No matching nodes"));
            return;
        }
        let changed = if side {''', '''        let changed = if side {''')
    change(MENU, '''            let changed = self.palette.purpose.pick(&mut rail, &rows, sidebar, true);''',
           '''            // Preserve the original wire-compatible rail order across searches.
            let unfiltered;
            let slots = if self.palette.query.trim().is_empty() {
                &rows
            } else {
                unfiltered = choices(&self.graph, wire, "");
                &unfiltered
            };
            let changed = self.palette.purpose.pick(&mut rail, &rows, sidebar, Some(slots));''')
    change(MENU, "self.palette.purpose.pick(ui, &rows, width, false)",
           "self.palette.purpose.pick(ui, &rows, width, None)")
    change(MENU, "(screen.x - 30.).clamp(150., 226.)", "(screen.x - 30.).clamp(40., 226.)")
    change(MENU, "        let screen = ui.ctx().content_rect().size();",
           """        let screen = ui.ctx().content_rect().size();
        let top = ui.cursor().min.y;""")
    change(MENU, "        let room = (screen.y - if side { 78. } else { 100. }).clamp(40., 358.);",
           """        // Keep the old long-list target. Only shrink below it when the header
        // and the popup's two 7-point margins, border and gap would no longer fit.
        let available = (screen.y - (ui.cursor().min.y - top) - 20.).max(1.);
        let room = (screen.y - if side { 78. } else { 100. }).clamp(40., 358.).min(available);""")
    change(MENU, '''            .id_salt("matching-nodes")
            .max_height(list.available_height())''', '''            .id_salt("matching-nodes")
            .min_scrolled_height(0.)
            .max_height(list.available_height())''')
    change(MENU, '''        let dimension_changed =
            self.palette''', '''        list.set_clip_rect(list.clip_rect().intersect(area));
        if rows.is_empty() {
            // Keep the selection and dimension for clearing the search. Never index an empty list.
            list.label(tr("No matching nodes"));
            ui.advance_cursor_after_rect(area);
            return;
        }
        let dimension_changed =
            self.palette''')
    change(PURPOSE, '''    pub(super) fn pick(&mut self, ui: &mut Ui, entries: &[Entry], width: f32, side: bool) -> bool {''',
           '''    pub(super) fn pick(
        &mut self,
        ui: &mut Ui,
        entries: &[Entry],
        width: f32,
        rail: Option<&[Entry]>,
    ) -> bool {''')
    change(PURPOSE, '''        if !filters.iter().any(|(f, _)| f == self) {''',
           '''        if !entries.is_empty() && !filters.iter().any(|(f, _)| f == self) {''')
    change(PURPOSE, '''        if side {
            ui.spacing_mut().item_spacing.y = 2.;
            for (f, count) in filters {
                let (rect, response) = ui.allocate_exact_size(vec2(width, 24.), Sense::click());
                if response.clicked() {''', '''        if let Some(slots) = rail {
            ui.spacing_mut().item_spacing.y = 2.;
            for (f, _) in Self::list(slots) {
                let count = filters.iter().find(|(id, _)| *id == f).map_or(0, |(_, n)| *n);
                let enabled = count > 0;
                let sense = if enabled { Sense::click() } else { Sense::hover() };
                let (rect, response) = ui.allocate_exact_size(vec2(width, 24.), sense);
                if enabled && response.clicked() {''')
    change(PURPOSE, 'if f == *self || response.hovered() {', 'if f == *self || (enabled && response.hovered()) {')
    change(PURPOSE, '''                    f.name(),
                    theme::body(),
                    color::TEXT_STRONG,''', '''                    f.name(),
                    theme::body(),
                    if enabled { color::TEXT_STRONG } else { color::TITLE_TEXT },''')
    change(PURPOSE, '''                response.on_hover_cursor(egui::CursorIcon::PointingHand);''',
           '''                if enabled {
                    response.on_hover_cursor(egui::CursorIcon::PointingHand);
                }''')
    change(PURPOSE, '''                *self = filters[i].0;''', '''                if !entries.is_empty() {
                    *self = filters[i].0;
                }''')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    old, route, upstream = sources(args.offline)
    new = old.copy()
    revise(new)
    out = args.out
    out.mkdir(exist_ok=False)
    chunks, hashes = [], {}
    for path, text in new.items():
        hashes[path] = dict(before=sha(old[path].encode()), after=sha(text.encode()))
        chunks.append(f"diff --git a/{path} b/{path}\n")
        chunks.extend(difflib.unified_diff(old[path].splitlines(True), text.splitlines(True),
                                           "a/" + path, "b/" + path))
        (out / Path(path).name).write_bytes(text.encode())
    (out / "desktop-picker.patch").write_bytes("".join(chunks).encode())
    web = ["web/panels.mjs", "web/style.css"]
    (out / "web-picker.patch").write_bytes(git("diff", "--binary", "--full-index", WEB_BASE, "HEAD", "--", *web))
    for path in web:
        hashes[path] = dict(before=sha(git("show", f"{WEB_BASE}:{path}")), after=sha(git("show", f"HEAD:{path}")))
    meta = dict(version="342.1", desktop_upstream=upstream, route=route, offline_sha256=OFFLINE_SHA,
                web_base=WEB_BASE, commit=git("rev-parse", "HEAD").decode().strip(),
                branch=git("branch", "--show-current").decode().strip(), files=hashes, tested=False)
    (out / "sources.json").write_bytes((json.dumps(meta, indent=2) + "\n").encode())
    for name in ["README.md", "VERIFY.md", "package.py"]:
        (out / name).write_bytes((HERE / name).read_text(encoding="utf-8").encode())
    (out / "SHA256SUMS.txt").write_bytes("".join(
        f"{sha(f.read_bytes())}  {f.name}\n" for f in sorted(out.iterdir())).encode())
    with ZipFile(str(out) + ".zip", "x", compression=ZIP_DEFLATED) as z:
        for f in sorted(out.iterdir()):
            z.write(f, f.name)


if __name__ == "__main__":
    main()
