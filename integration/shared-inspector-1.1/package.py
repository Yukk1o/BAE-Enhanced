"""Package shared inspector 1.1.0 and its 406.1 Enhanced web integration."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
BASE = "13252f2e5fbc375d61b78b232abf2f8f6c679bd2"
VERSION = "406.1"
PATCH = f"web-{VERSION}.patch"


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
    files = {PATCH: git("diff", "--binary", BASE, head, "--", "web")}
    files.update({f"source/{p}": git("show", f"{head}:{p}") for p in paths})
    for name in ("README.md", "VERIFY.md", "package.py"):
        files[name] = git("show", f"{head}:integration/shared-inspector-1.1/{name}")
    for name in ("canvas.md", "index.md"):
        files[f"aex/{name}"] = git("show", f"{head}:docs/aex/{name}")
    for name in ("bae-inspector.js", "bae-inspector.css"):
        files[f"shared/{name}"] = files[f"source/web/{name}"]
    files["shared/LICENSE"] = git("show", f"{head}:LICENSE")
    files["shared/INTERFACE.md"] = git("show", f"{head}:integration/shared-inspector-1.1/INTERFACE.md")

    manifest = {
        "version": VERSION,
        "branch": git("branch", "--show-current").decode().strip(),
        "baseline": BASE,
        "head": head,
        "commits": git("log", "--reverse", "--format=%H %s", f"{BASE}..{head}").decode().splitlines(),
        "web": {p: {"before": sha(git("show", f"{BASE}:{p}")), "after": sha(files[f"source/{p}"])}
                for p in paths},
        "shared_inspector": {
            "version": "1.1.0",
            "license": "Apache-2.0",
            "origin": "Yukk1o/BAE-Enhanced",
            "source_commit": git("log", "-1", "--format=%H", head, "--",
                                 "web/bae-inspector.js", "web/bae-inspector.css").decode().strip(),
            "sha256": {name: sha(files[f"shared/{name}"])
                       for name in ("bae-inspector.js", "bae-inspector.css")},
        },
        "evidence": {"historical": "397/e2353, 392.1 Enhanced web", "current": "source_only"},
        "artifacts": {p: sha(data) for p, data in sorted(files.items())},
        "desktop_change": False,
        "built": False,
        "tested": False,
        "host_started": False,
    }
    files["sources.json"] = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode()
    files["SHA256SUMS.txt"] = "".join(f"{sha(data)}  {p}\n" for p, data in sorted(files.items())).encode()

    args.out.mkdir()
    with ZipFile(archive, "x", ZIP_DEFLATED) as bundle:
        for name, data in sorted(files.items()):
            target = args.out / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            bundle.writestr(name, data)
    print(head, sha(files[PATCH]), sha(files["sources.json"]), sha(archive.read_bytes()), sep="\n")


if __name__ == "__main__":
    main()
