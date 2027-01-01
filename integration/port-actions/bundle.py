"""Produce separate LF deltas, source snapshots and provenance without a build."""
import argparse
import difflib
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile, ZIP_DEFLATED

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "node-picker"))
from package import git, sha, overlay, OFFLINE_SHA

BASE = "c8cfabff218f6f7dc4d5dba30ad9c4156e60167c"
HINTS = "6818f55586272ab70921a150623685d908cc3fea"
MOTION = "crates/bae-motion/src/node_graph.rs"


def hunks(patch):
    for block in re.split(r"(?m)^diff --git ", patch.decode()):
        path = re.search(r"(?m)^\+\+\+ b/(\S+)$", block)
        if path:
            yield path[1], block


def desktop(color, picker, archive):
    a, b = [(HERE / name).read_bytes() for name in
            ("desktop-hints.patch", "desktop-menu-after-hints.patch")]
    original = {}
    for source in (color, picker):
        metadata = json.loads((source / "sources.json").read_bytes())
        for key, entry in metadata["files"].items():
            if key.endswith(".rs"):
                data = (source / Path(key).name).read_bytes()
                if sha(data) != entry["after"]:
                    raise ValueError(key)
                original[key] = data
    if sha(archive.read_bytes()) != OFFLINE_SHA:
        raise ValueError("265.3 archive required")
    with ZipFile(archive) as z:
        manifest = json.loads(z.read("manifest.json"))
        doc = ""
        for release in manifest["routes"]["glow_bands"]["apply"]:
            for key, block in hunks(z.read(manifest["releases"][release]["patch"])):
                if key == MOTION:
                    doc = overlay(doc, block)
        original[MOTION] = doc.encode()
    states = [original]
    for change in (a,b):
        state = states[-1].copy()
        for key, block in hunks(change):
            state[key] = overlay(state.get(key, b"").decode(), block).encode()
        states.append(state)
    return states


def web():
    files = git("diff","--name-only",BASE,"HEAD","--","web").decode().splitlines()
    old = set(git("ls-tree","-r","--name-only",BASE,"web").decode().splitlines())
    hints = set(git("ls-tree","-r","--name-only",HINTS,"web").decode().splitlines())
    original = {k:git("show",BASE+":"+k) for k in files if k in old}
    middle = {k:git("show",HINTS+":"+k) for k in files if k in hints}
    final = {k:git("show","HEAD:"+k) for k in files}
    middle["web/workspace.css"] = final["web/workspace.css"]
    return original, middle, final


def menu_only(original, middle, final):
    """Project menu edits onto the pre-hints document using unchanged line spans."""
    result = original.copy()
    for key, data in final.items():
        if data == middle.get(key):
            continue
        if original.get(key) == middle.get(key):
            result[key] = data
            continue
        a,b,c = [s[key].splitlines(True) for s in (original,middle,final)]
        ranges = difflib.SequenceMatcher(None,b,a,autojunk=False).get_matching_blocks()
        changes = difflib.SequenceMatcher(None,b,c,autojunk=False).get_opcodes()
        for op,i,j,k,l in reversed(changes):
            if op == "equal":
                continue
            offsets = {y-x for x,y,n in ranges if x <= i and j <= x+n and n}
            if len(offsets) != 1:
                raise ValueError(f"Dependent edit in {key} at {i}")
            d = offsets.pop()
            a[i+d:j+d] = c[k:l]
        result[key] = b"".join(a)
    return result


def emit(out, info, platform, states):
    original, middle, final = states
    only = menu_only(*states)
    for suffix, before, after in (("hints",original,middle), ("menu",original,only),
                                  ("menu-after-hints",middle,final)):
        name = f"{platform}-{suffix}.patch"
        changed = {}
        parts = []
        for key, data in sorted(after.items()):
            if data == before.get(key):
                continue
            parts.append(f"diff --git a/{key} b/{key}\n")
            if key not in before:
                parts.append("new file mode 100644\n")
            parts.extend(difflib.unified_diff(before.get(key,b"").decode().splitlines(True),
                data.decode().splitlines(True), "a/"+key if key in before else "/dev/null", "b/"+key))
            changed[key] = dict(before=sha(before[key]) if key in before else None, after=sha(data))
        patch = "".join(parts).encode()
        (out/name).write_bytes(patch)
        info["patches"][name] = dict(sha256=sha(patch), files=changed)
    for key, data in final.items():
        if data != original.get(key):
            dest = out/"source"/key
            dest.parent.mkdir(exist_ok=True,parents=True)
            dest.write_bytes(data)


def main(root, common, out):
    color = root/"节点颜色与透明度-347.1"
    picker = root/"添加节点弹窗-342.1"
    offline = root/"节点图离线安装与回退-265.3/BAE-node-graphs-offline-265.3.zip"
    vector = common/"vector356"
    inputs = [offline, picker/"desktop-picker.patch", color/"desktop-color.patch",
              common/"ports354.zip", vector/"conversions.json", vector/"conversions.mjs",
              vector/"examples/independent-axes.baegraph"]
    info = dict(version="357.1", branch=git("branch","--show-current").decode().strip(),
                head=git("rev-parse","HEAD").decode().strip(), web_base=BASE,
                desktop_base=json.loads((color/"sources.json").read_bytes())["desktop_upstream"],
                input_sha256={p.name:sha(p.read_bytes()) for p in inputs},
                desktop_route=["200.1","199.1","211.1","224.1","232.1","254.1","277.1","342.1","347.1"],
                tested=False, patches={})
    states = desktop(color,picker,offline)
    out.mkdir(exist_ok=False)
    emit(out,info,"desktop",states)
    emit(out,info,"web",web())
    (out/"examples").mkdir()
    for sample in sorted((vector/"examples").glob("*.baegraph")):
        if sample.stem not in ("color-luminance","float-color"):
            (out/"examples"/sample.name).write_bytes(sample.read_bytes())
    with ZipFile(common/"ports354.zip") as z:
        (out/"presentation.json").write_bytes(z.read("presentation.json"))
    (out/"conversions.json").write_bytes((vector/"conversions.json").read_bytes())
    for name in ("README.md","VERIFY.md","bundle.py","generate.py","delta.py"):
        (out/name).write_bytes(git("show","HEAD:integration/port-actions/"+name))
    (out/"sources.json").write_bytes((json.dumps(info,indent=2,ensure_ascii=False)+"\n").encode())
    paths = sorted(f for f in out.rglob("*") if f.is_file())
    manifest = out/"SHA256SUMS.txt"
    manifest.write_bytes("".join(f"{sha(f.read_bytes())}  {f.relative_to(out).as_posix()}\n" for f in paths).encode())
    with ZipFile(str(out)+".zip","x",compression=ZIP_DEFLATED) as z:
        for f in paths+[manifest]:
            z.write(f,f.relative_to(out).as_posix())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ["root","common","out"]:
        parser.add_argument("--"+option,type=Path,required=True)
    main(**vars(parser.parse_args()))
