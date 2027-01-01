"""Write a product delta from two isolated sets of desktop source files."""
from pathlib import Path
import difflib
import sys

HERE = Path(__file__).resolve().parent
UI = "crates/bae-ui-motion/src/node_graph/"
SPECIAL = {"graph.rs": "crates/bae-motion/src/node_graph.rs",
           "node_graph.rs": UI[:-1]+".rs", "purpose.rs": UI+"palette/purpose.rs"}

def path(name):
    return SPECIAL.get(name, UI+name)

def delta(before, after):
    for file in sorted(after.glob("*.rs")):
        key = path(file.name)
        old = before / file.name
        a = old.read_text(encoding="utf8") if old.exists() else ""
        b = file.read_text(encoding="utf8")
        if a == b:
            continue
        yield f"diff --git a/{key} b/{key}\n"
        if not old.exists():
            yield "new file mode 100644\n"
        yield from difflib.unified_diff(a.splitlines(True), b.splitlines(True),
                                      "a/"+key if old.exists() else "/dev/null", "b/"+key)

if __name__ == "__main__":
    a,b,name = sys.argv[1:]
    (HERE/name).write_bytes("".join(delta(HERE/a, HERE/b)).encode())
