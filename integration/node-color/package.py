"""Generate both independent 347.1 deltas, inputs and provenance. No desktop checkout."""
import argparse
import difflib
import json
from pathlib import Path
import re
import sys
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "node-picker"))
from package import OFFLINE_SHA, git, overlay, sha

BASE = "80d7129802ad5d90e16a4481bdab55a8b0df32de"
MODULE = "crates/bae-ui-motion/src/node_graph/color_edit.rs"
WEB = ["web/" + f for f in (
    "app.mjs", "board.mjs", "node-color.mjs", "panels.mjs", "wgsl.mjs", "workspace.css"
)]


def source(path, rev="HEAD"):
    return git("show", f"{rev}:{path}")


def hunks(data):
    for diff in re.split(r"(?m)^diff --git ", data.decode()):
        path = re.search(r"(?m)^\+\+\+ b/(\S+)$", diff)
        if path:
            yield path[1], diff


def package(archive, out):
    if sha(archive.read_bytes()) != OFFLINE_SHA:
        raise ValueError("Expected the original 265.3 offline archive")
    wiring = source("integration/node-color/wiring.patch")
    old = {k: "" for k, _ in hunks(wiring)}
    with ZipFile(archive) as z:
        manifest = json.loads(z.read("manifest.json"))
        route = manifest["routes"]["glow_bands"]["apply"]
        for release in route:
            for key, delta in hunks(z.read(manifest["releases"][release]["patch"])):
                if key in old:
                    old[key] = overlay(old[key], delta)
    out.mkdir(exist_ok=False)
    meta = dict(version="347.1", web_base=BASE, commit=git("rev-parse", "HEAD").decode().strip(),
                branch=git("branch", "--show-current").decode().strip(),
                desktop_upstream=manifest["upstream"]["commit"], route=route,
                offline_sha256=OFFLINE_SHA, tested=False, files={}, examples={})
    for key, delta in hunks(wiring):
        updated = overlay(old[key], delta).encode()
        meta["files"][key] = dict(before=sha(old[key].encode()), after=sha(updated))
        (out / Path(key).name).write_bytes(updated)
    module = source("integration/node-color/color_edit.rs")
    meta["files"][MODULE] = dict(before=None, after=sha(module))
    (out / "color_edit.rs").write_bytes(module)
    new = f"diff --git a/{MODULE} b/{MODULE}\nnew file mode 100644\n"
    new += "".join(difflib.unified_diff([], module.decode().splitlines(True), "/dev/null", "b/" + MODULE))
    (out / "desktop-color.patch").write_bytes(wiring + new.encode())
    (out / "web-color.patch").write_bytes(git("diff", "--binary", "--full-index", BASE, "HEAD", "--", *WEB))
    for key in WEB:
        before = None if key == "web/node-color.mjs" else sha(source(key, BASE))
        meta["files"][key] = dict(before=before, after=sha(source(key)))
    for path in ["assets/node-graphs/solid-color.baegraph", "examples/published-gradient.baegraph",
                 "examples/pulse-ports.baegraph"]:
        original = source(path, BASE)
        data = json.loads(original)
        sample = [0.1234567, 0.3456789, 0.8765432, 0.0]
        if data["id"] == "solid_color":
            data["nodes"][0]["operation"]["value"] = sample
        elif data["id"] == "published_gradient":
            gradient = next(n for n in data["nodes"] if n["id"] == "gradient")
            for key, rgba in (("a", sample), ("b", [0.91, 0.35, 0.17, 0.4321987])):
                gradient["input_defaults"][key]["value"] = rgba
                next(p for p in data["public_parameters"] if p["id"] == key)["default"] = rgba
        else:
            tint = next(p for p in data["nodes"][0]["operation"]["inputs"] if p["key"] == "tint")
            tint["default"] = [0.1234567, 0.3456789, 0.8765432, 0.4321987]
        name = "color-" + Path(path).name
        (out / name).write_bytes((json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode())
        meta["examples"][name] = dict(source=path, before=sha(original), format=data["format_version"])
    (out / "sources.json").write_bytes((json.dumps(meta, indent=2) + "\n").encode())
    for name in ["README.md", "VERIFY.md", "package.py"]:
        (out / name).write_bytes(source("integration/node-color/" + name))
    (out / "SHA256SUMS.txt").write_bytes("".join(
        f"{sha(f.read_bytes())}  {f.name}\n" for f in sorted(out.iterdir())).encode())
    with ZipFile(str(out) + ".zip", "x", compression=ZIP_DEFLATED) as z:
        for f in sorted(out.iterdir()):
            z.write(f, f.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    package(args.offline, args.out)
