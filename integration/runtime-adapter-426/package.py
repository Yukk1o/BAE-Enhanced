"""Seal the runtime adapter source increment without building or applying it."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
BASE = "97ddd2254965c5ef62b02b2047affcc0d464b6be"
VERSION = "426.1"
PATCH = f"web-{VERSION}.patch"
SCOPE = ("web", "tools/build-field-demo.mjs", "tests/web.mjs",
         "tests/web-procedural.mjs", "tests/web-selection.mjs")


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
    paths = git("diff", "--name-only", BASE, head, "--", *SCOPE).decode().splitlines()
    added = set(git("diff", "--name-only", "--diff-filter=A", BASE, head, "--", *SCOPE).decode().splitlines())
    files = {PATCH: git("diff", "--binary", BASE, head, "--", *SCOPE)}
    files.update({f"source/{path}": git("show", f"{head}:{path}") for path in paths})
    for name in ("README.md", "VERIFY.md", "RUNTIME-ADAPTER.md", "package.py"):
        files[name] = git("show", f"{head}:integration/runtime-adapter-426/{name}")
    for name in ("canvas.md", "index.md"):
        files[f"aex/{name}"] = git("show", f"{head}:docs/aex/{name}")

    manifest = {
        "version": VERSION,
        "baseline": BASE,
        "branch": git("branch", "--show-current").decode().strip(),
        "head": head,
        "commits": git("log", "--reverse", "--format=%H %s", f"{BASE}..{head}").decode().splitlines(),
        "paths": {p: {"before": None if p in added else sha(git("show", f"{BASE}:{p}")),
                      "after": sha(files[f"source/{p}"])} for p in paths},
        "shared_inspector": {"version": "1.1.0",
            "sha256": {name: sha(git("show", f"{head}:web/{name}"))
                       for name in ("bae-inspector.js", "bae-inspector.css")}},
        "references": {"original_contract": "424/e2480",
            "original_source_0_1_22_sha256": "0e22b868da077db704a98782bff30b07d4fd60e7f6a463d2cafa5f00d7983b9e"},
        "artifacts": {name: sha(data) for name, data in sorted(files.items())},
        "original_runtime_wired": False, "built": False, "tested": False, "host_started": False,
    }
    files["sources.json"] = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()
    files["SHA256SUMS.txt"] = "".join(f"{sha(data)}  {name}\n" for name, data in sorted(files.items())).encode()

    args.out.mkdir()
    with ZipFile(archive, "x", ZIP_DEFLATED) as bundle:
        for name, data in sorted(files.items()):
            path = args.out / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            bundle.writestr(name, data)
    print(head, sha(files[PATCH]), sha(files["sources.json"]), sha(archive.read_bytes()), sep="\n")


if __name__ == "__main__":
    main()
