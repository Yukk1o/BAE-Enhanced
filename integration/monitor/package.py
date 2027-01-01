"""Produce the desktop-only delta from the sealed 277.1 Git tree, without checkout."""
import argparse
import difflib
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
TREE = "3d6e6dc9ad47cef6467f0d62cab7986eb81b9464"
ROOT = "crates/bae-ui-motion/src/node_graph/"
VERSION = "316.1"


def fragment(name):
    return (HERE / name).read_text(encoding="utf-8").rstrip() + "\n\n"


def revise(files):
    def change(path, old, new):
        if files[path].count(old) != 1:
            raise ValueError(f"ambiguous or missing anchor in {path}: {old}")
        files[path] = files[path].replace(old, new)

    monitor = "monitor.rs"
    gpu = "monitor/gpu.rs"
    source = "monitor/source.rs"
    layer = "monitor/layer.rs"
    change(monitor, "struct Cached {", fragment("target.rs") + "struct Cached {\n    sink: Option<Sink>,")
    change(monitor, "        let result = compile(graph, &edit, &target, live);", """        let sink = if target.is_none() { sink(graph) } else { None };
        if self.cache.as_ref().is_some_and(|c| {
            c.target != target || c.live != live || c.sink != sink
        }) {
            // Invalidate before compilation, including its early error path.
            self.retire();
        }
        let result = compile(graph, &edit, &target, live);""")
    change(monitor, "        self.cache = Some(Cached {", "        self.cache = Some(Cached {\n            sink,")
    change(monitor, """        if already_drawn
            || !graph.editable()""", """        if already_drawn {
            return;
        }
        if !graph.editable()""")
    change(monitor, """        {
            return;
        }
        if !self.prepared {""", """        {
            // A CPU gradient or an unsupported document owns the card now.
            self.output.retire();
            self.output_error = false;
            return;
        }
        if !self.prepared {""")
    change(monitor, """        self.output_error = status.is_err();
        if let Ok(ready)""", """        self.output_error = status.is_err()
            || ((status == Ok(false) || self.source.waiting) && self.output_handle().is_some());
        if let Ok(ready)""")
    change(monitor, """        if self.full_output {
            self.output_error = status.is_err();
        }
        let graph = stream.cache""", """        let handle = stream.gpu.as_ref().and_then(Gpu::handle);
        let retained = handle.is_some() && (status != Ok(true) || self.source.waiting);
        if self.full_output {
            self.output_error = status.is_err() || retained;
        }
        let graph = stream.cache""")
    change(monitor, """        let handle = stream.gpu.as_ref().and_then(Gpu::handle);
        if let Some(id) = handle {""", "        if let Some(id) = handle {")
    change(monitor, "let message = if status.is_err() && handle.is_some() {",
           "let message = if retained {")

    change(gpu, "struct Job {", "struct Job {\n    obsolete: bool,")
    change(gpu, "    pub(super) fn handle(&self) -> Option<u64> {",
           fragment("retire.rs") + "    pub(super) fn handle(&self) -> Option<u64> {\n        self.last.as_ref()?;")
    change(gpu, "if &*job.shader == shader {", "if !job.obsolete && &*job.shader == shader {")
    change(gpu, "self.job = Some(Job { shader, work });", """self.job = Some(Job {
                obsolete: false,
                shader,
                work,
            });""")

    change(source, "struct Added {", fragment("binding.rs") + "struct Added {")
    change(source, "    bound: Option<Instance>,", """    bound: Option<Instance>,
    inputs: Option<(u64, Vec<InputEffect>)>,""")
    change(source, "            self.source.bound = next;", """            self.source.bound = next;
            self.source.inputs = None;""")
    change(source, "        self.feed.as_ref()?.frame.as_ref()", """        let feed = self.feed.as_ref()?;
        if !feed.usable {
            return None;
        }
        feed.frame.as_ref()""")
    change(source, """        self.frame()
            .map_or(Preview::SIZE, |f| f.full)""", """        self.feed.as_ref().and_then(|feed| feed.frame.as_ref())
            .map_or(Preview::SIZE, |f| f.full)""")
    change(source, "        let live = self.live();", """        if self.source.inputs_changed(cx) {
            self.output.retire();
            self.branch.retire();
            self.output_error = false;
            // Retain one checkout worker. Its scene key includes the stage
            // revision, so late frames cannot satisfy the new request.
        }
        let live = self.live();""")
    change(source, """            self.branch.refresh(graph, edit.clone(), port, live);
        }""", """            self.branch.refresh(graph, edit.clone(), port, live);
        } else {
            self.branch.park(graph, &edit);
        }""")

    # A checkout is shared *input*, never a completed branch preview. When
    # waiting, only playhead lag within an otherwise matching request is safe.
    change(layer, "    pub frame: Option<Frame>,", """    pub frame: Option<Frame>,
    pub usable: bool,""")
    change(layer, "            frame: None,", "            frame: None,\n            usable: false,")
    change(layer, "        let Some(files) =", "        self.usable = false;\n        let Some(files) =")
    change(layer, """        if self
            .completed
            .as_ref()
            .is_some_and(|c| c.covers(&next, false))""", """        self.usable = self.error.is_none()
            && self.retry.is_none()
            && self.completed.as_ref().is_some_and(|c| c.covers(&next, playing));
        if self
            .completed
            .as_ref()
            .is_some_and(|c| c.covers(&next, false))""")
    change(layer, """        } else {
            self.retry = None;
        }
        if !self.busy {""", """        } else if self.retry.take().is_some() {
            // An incomplete request must never become a successful cache
            // hit if the playhead moves away and then immediately returns.
            self.completed = None;
        }
        if !self.busy {""")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    old = {name: subprocess.check_output(
        ["git", "-C", str(args.repo), "show", f"{TREE}:{ROOT}{name}"]
    ).decode() for name in ("monitor.rs", "monitor/gpu.rs", "monitor/source.rs", "monitor/layer.rs")}
    new = old.copy()
    revise(new)
    chunks, files = [], {}
    for name, text in new.items():
        path = ROOT + name
        files[path] = {"before": sha(old[name].encode()), "after": sha(text.encode())}
        chunks.append(f"diff --git a/{path} b/{path}\n")
        chunks.extend(difflib.unified_diff(old[name].splitlines(True), text.splitlines(True),
                                           "a/" + path, "b/" + path))
    meta = dict(version=VERSION, desktop_tree=TREE, base="277.1",
                upstream="34b2fdc631f15469d34098461787b00bc1e601e0",
                enhanced="c7ffc507eb6b842289cec8c6536c5f45bfd7ca6c",
                files=files, tested=False)
    out = args.out
    out.mkdir(parents=True, exist_ok=False)
    (out / f"monitor-target-{VERSION}.patch").write_bytes("".join(chunks).encode())
    (out / "sources.json").write_bytes((json.dumps(meta, indent=2) + "\n").encode())
    for name in ["package.py", "binding.rs", "target.rs", "retire.rs", "README.md", "VERIFY.md"]:
        (out / name).write_bytes((HERE / name).read_text(encoding="utf-8").encode())
    (out / "SHA256SUMS.txt").write_bytes("".join(
        f"{sha(f.read_bytes())}  {f.name}\n" for f in sorted(out.iterdir())).encode())
    with ZipFile(str(out) + ".zip", "x", compression=ZIP_DEFLATED) as z:
        for f in sorted(out.iterdir()):
            z.write(f, f.name)


if __name__ == "__main__":
    main()
