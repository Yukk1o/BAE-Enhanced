"""Package the 420.1 Enhanced web source increment and verification inputs."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
BASE = "9749d64630ccd4ec4d32a894aa7a38006579e17c"
VERSION = "420.1"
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
        files[name] = git("show", f"{head}:integration/inspector-search-420/{name}")
    for name in ("canvas.md", "index.md"):
        files[f"aex/{name}"] = git("show", f"{head}:docs/aex/{name}")
    for name in ("tidal-light.baegraph", "published-gradient.baegraph"):
        files[f"examples/{name}"] = git("show", f"{BASE}:examples/{name}")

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
            "sha256": {p: sha(git("show", f"{head}:{p}"))
                       for p in ("web/bae-inspector.js", "web/bae-inspector.css")},
        },
        "evidence": {"historical": "408/e2399-e2400, 402.1 Enhanced web",
                     "upstream_reference": "417/e2448, 0.1.21 SEARCH-MATCHES.md",
                     "current": "source_only"},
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
