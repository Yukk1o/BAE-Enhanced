"""Finish a newly generated source directory. No build, desktop checkout or host."""
import argparse
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from generate import HERE, PATCH, pinned, sha
from package import git


def write(path, data):
    with path.open("xb") as f:
        f.write(data)


def axes_workspace(graph):
    group = {
        "ids": ["source", "axes"], "name": "双路控制", "closed": True,
        "inputs": [], "outputs": [
            {"node": "axes", "port": "z", "name": "控制", "memo": "opacity"},
            {"node": "axes", "port": "y", "name": "控制", "memo": "mix"}
        ]
    }
    # Retain the original graph slice, even the spelling of decimal numbers.
    return (b'{"format":"local.node-canvas.workspace","version":1,"graph":'
            + graph + b',"groups":' + json.dumps([group], ensure_ascii=False).encode()
            + b',"folds":[],"layout_note":"axes-z-y"}\n')


def bundle(root, out):
    archive = Path(str(out) + ".zip")
    info = json.loads((out / "desktop.json").read_bytes())
    if archive.exists() or (out / "sources.json").exists():
        raise FileExistsError("Choose a new delivery directory")
    examples = out / "examples"
    axes = pinned(root / "端口用途与通道-357.1/examples/independent-axes.baegraph",
                  "23668f6ce07772f085a29b09eb4871e419c4b00923e9f73c2cd7dc168610a93e")
    roundtrip = pinned(root / "分组端口换序-366.1.zip",
                       "3794f0fac5afc770ed8cdeea2b5792b34361551904656060d12d0b5173d8b6de")
    examples.mkdir()
    write(examples / "independent-axes.baegraph", axes)
    write(examples / "axes-workspace.json", axes_workspace(axes))
    write(examples / "endpoint-roundtrip-366.1.zip", roundtrip)
    documents = ("README.md", "VERIFY.md", "generate.py", "bundle.py")
    for name in documents:
        write(out / name, (HERE / name).read_bytes())
    info.update(branch=git("branch", "--show-current").decode().strip(),
                head=git("rev-parse", "HEAD").decode().strip(),
                commits=git("log", "--reverse", "--format=%H %s",
                            info["ports_head"] + "..HEAD").decode().splitlines(),
                examples={f.name: sha(f.read_bytes()) for f in sorted(examples.iterdir())})
    write(out / "sources.json", (json.dumps(info, indent=2, ensure_ascii=False) + "\n").encode())
    entries = sorted([out / name for name in (*documents, PATCH, "desktop.json", "sources.json")]
                     + [out / "source" / name for name in info["files"]]
                     + [examples / name for name in info["examples"]])
    sums = "".join(f"{sha(p.read_bytes())}  {p.relative_to(out).as_posix()}\n" for p in entries)
    write(out / "SHA256SUMS.txt", sums.encode())
    with ZipFile(archive, "x", compression=ZIP_DEFLATED) as z:
        for path in entries + [out / "SHA256SUMS.txt"]:
            z.write(path, path.relative_to(out).as_posix())
    for path in (archive, out / PATCH, out / "README.md", out / "VERIFY.md",
                 out / "sources.json", out / "SHA256SUMS.txt", examples / "axes-workspace.json"):
        print(sha(path.read_bytes()), path.name)
    print(info["head"], len(entries), "manifest entries")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    bundle(args.root, args.out)
