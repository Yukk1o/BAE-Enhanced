"""Export the 395.1 source patch and documentation from a committed checkout."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
BASE = "4caac618505b0c6d26b6627ea3c71b258633367d"


def git(*args):
    return subprocess.check_output(["git", "-C", str(REPO), *args])


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    reader = argparse.ArgumentParser(description=__doc__)
    reader.add_argument("--output", required=True, type=Path)
    args = reader.parse_args()
    archive = Path(f"{args.output}.zip")
    if archive.exists() or args.output.exists():
        raise FileExistsError(args.output)
    head = git("rev-parse", "HEAD").decode().strip()
    paths = git("diff", "--name-only", BASE, head, "--", "web").decode().splitlines()
    added = set(git("diff", "--name-only", "--diff-filter=A", BASE, head, "--", "web").decode().splitlines())
    files = {"web-395.1.patch": git("diff", "--binary", BASE, head, "--", "web")}
    files.update({"source/" + p: git("show", f"{head}:{p}") for p in paths})
    files.update({name: git("show", f"{head}:integration/blank-graph/{name}") for name in
                  ("README.md", "VERIFY.md", "blank-example.baegraph", "package.py")})
    for doc in ("canvas.md", "index.md"):
        files["aex/" + doc] = git("show", f"{head}:docs/aex/{doc}")
    manifest = dict(version="395.1", baseline=BASE, head=head,
        branch="Yukk1o/blank-graph-395",
        commits=git("log", "--reverse", "--format=%H %s", BASE + "..HEAD").decode().splitlines(),
        web={p: dict(before=None if p in added else sha(git("show", f"{BASE}:{p}")),
                     after=sha(files["source/" + p])) for p in paths},
        artifacts={p: sha(data) for p, data in sorted(files.items())},
        desktop_product_change=False, built=False, tested=False, host_started=False)
    files["sources.json"] = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()
    files["SHA256SUMS.txt"] = "".join(f"{sha(data)}  {p}\n" for p, data in sorted(files.items())).encode()
    args.output.mkdir()
    with ZipFile(archive, "x", compression=ZIP_DEFLATED) as z:
        for p, data in sorted(files.items()):
            destination = args.output / p
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(data)
            z.writestr(p, data)
    print(head, sha(files["web-395.1.patch"]), sha(files["sources.json"]),
          sha(files["SHA256SUMS.txt"]), sha(archive.read_bytes()), sep="\n")


if __name__ == "__main__":
    main()
