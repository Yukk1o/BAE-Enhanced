"""Editable full-width seam and last-row sources. No rendered data is included."""
import argparse
from pathlib import Path

from glow_fixtures import fixture


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--seam", type=int, default=1086, help="first row of the next strip")
    args = parser.parse_args()
    if not 2 <= args.seam <= 2157:
        parser.error("the seam needs two surrounding rows inside the 2160-row layer")
    args.destination.mkdir(parents=True, exist_ok=True)

    def emit(name, start, values, alpha):
        points = [(1919, start + i, (gray, gray, gray, alpha)) for i, gray in enumerate(values)]
        with (args.destination / (name + ".baegraph")).open("x", encoding="utf-8", newline="\n") as f:
            f.write(fixture(name, points))

    emit("seam-2160", args.seam - 1, (.5, .2), .5)
    emit("rows-2160", args.seam - 1, (.5, .3, .6), .75)
    emit("tail-2173", 2170, (.5, .3, .6), .75)


if __name__ == "__main__":
    main()
