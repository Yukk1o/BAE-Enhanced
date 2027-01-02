"""Export a small 399.1 patch, exact source and verification notes."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
BASE = "409ad5a410781722ad3b7aaa580d0f2fbcbca521"


def git(*args):
    return subprocess.check_output(["git", "-C", str(REPO), *args])


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    archive = Path(f"{args.out}.zip")
    if args.out.exists() or archive.exists():
        raise FileExistsError(args.out)
    head = git("rev-parse", "HEAD").decode().strip()
    paths = git("diff", "--name-only", BASE, head, "--", "web").decode().splitlines()
    files = {"web-399.1.patch": git("diff", "--binary", BASE, head, "--", "web")}
    files.update({"source/" + p: git("show", f"{head}:{p}") for p in paths})
    for name in ("README.md", "VERIFY.md", "solid-source.baegraph", "package.py"):
        files[name] = git("show", f"{head}:integration/loose-wire/{name}")
    for name in ("canvas.md", "index.md"):
        files["aex/" + name] = git("show", f"{head}:docs/aex/{name}")
    manifest = dict(version="399.1", branch="Yukk1o/loose-wire-palette-399", baseline=BASE, head=head,
        commits=git("log", "--reverse", "--format=%H %s", BASE + "..HEAD").decode().splitlines(),
        web={p: dict(before=sha(git("show", f"{BASE}:{p}")), after=sha(files["source/" + p])) for p in paths},
        evidence=dict(earlier_color_drag=385, earlier_reverse_drag=361, current="source_only"),
        artifacts={p: sha(data) for p, data in sorted(files.items())},
        desktop_change=False, built=False, tested=False, host_started=False)
    files["sources.json"] = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode()
    files["SHA256SUMS.txt"] = "".join(f"{sha(data)}  {p}\n" for p, data in sorted(files.items())).encode()
    args.out.mkdir()
    with ZipFile(archive, "x", ZIP_DEFLATED) as z:
        for name, data in sorted(files.items()):
            target = args.out / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            z.writestr(name, data)
    print(head, sha(files["web-399.1.patch"]), sha(files["sources.json"]), sha(archive.read_bytes()), sep="\n")


if __name__ == "__main__":
    main()
