"""Generate editable point sources for the edge, diagonal and seam examples."""
import json
from pathlib import Path
import sys


def straight(rgba):
    def encode(v):
        return 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
    return [encode(v / rgba[3]) for v in rgba[:3]] + [rgba[3]]


def fixture(name, points, masked=False):
    source = Path(__file__).resolve().parents[1] / "examples/spark-glow.baegraph"
    doc = json.loads(source.read_text(encoding="utf-8"))
    tail = doc["nodes"][next(i for i, n in enumerate(doc["nodes"]) if n["id"] == "clip"):]
    ids = {n["id"] for n in tail}
    wires = [w for w in doc["connections"] if all(w[k]["node"] in ids for k in ("from", "to"))]
    nodes = []

    def link(output, target, port):
        node, _, key = output.partition(".")
        wires.append({"from": {"node": node, "port": key or "value"},
                      "to": {"node": target, "port": port}})

    def add(key, x, y, kind, **params):
        nodes.append({"id": key, "version": 1, "position": [x, y],
                      "operation": {"kind": kind, **params}})
        return key

    def math(key, x, y, operation, a, b=None, ty="float"):
        add(key, x, y, "math", operation=operation, value_type=ty)
        link(a, key, "a" if b else "value")
        if b:
            link(b, key, "b")
        return key

    add("pixel", 0, 0, "position")
    add("one", 630, 0, "float", value=1)
    color = add("clear", 1300, 0, "color", value=[0, 0, 0, 0])
    if masked:
        add("zero", 930, 1100, "float", value=0)
    for i, (x, y, rgba) in enumerate(points):
        top = i * 490 + 180
        coord = add(f"center{i}", 0, top, "vec2", value=[x + 0.5, y + 0.5])
        delta = math(f"delta{i}", 320, top, "subtract", "pixel", coord, "vec2")
        distance = math(f"radius{i}", 630, top, "length", delta, ty="vec2")
        factor = math(f"weight{i}", 930, top, "subtract", "one", distance)
        paint = add(f"paint{i}", 1300, top, "color", value=straight(rgba))
        blend = add(f"mix{i}", 1700 + i * 320, top, "color_math", operation="mix")
        link(color, blend, "a")
        link(paint, blend, "b")
        link(factor, blend, "factor")
        color = blend + ".color"
        if masked:
            math(f"spot{i}", 1300, top + 210, "max", factor, "zero")
    mask = "one"
    if masked:
        add("half_mask", 1690, 1100, "float", value=0.5)
        math("right", 2050, 1050, "multiply", "spot1", "half_mask")
        mask = math("coverage", 2450, 900, "add", "spot0", "right")
    link(mask, "clip", "mask")
    link(color, "clip", "color")
    doc.update(id=name.replace("-", "_"), name=name, english_name=name,
               nodes=nodes + tail, connections=wires)
    return json.dumps(doc, indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    for name, points in [
        ("edge-3x3", [(1, 1, (.8, .4, 0, .8)), (2, 1, (.5, .25, 0, .5))]),
        ("diagonal-3x3", [(0, 0, (.5, .5, .5, 1))]),
        ("seam-3x4", [(1, 1, (.5, .5, .5, .5)), (1, 2, (.2, .2, .2, .5))]),
    ]:
        with (out / (name + ".baegraph")).open("x", encoding="utf-8", newline="\n") as f:
            f.write(fixture(name, points, name == "edge-3x3"))
