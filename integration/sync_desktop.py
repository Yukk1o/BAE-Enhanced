"""Assemble the v11 desktop sources on a dedicated BetterEffects 0.2.17 checkout."""

import argparse
import hashlib
import io
import os
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
BASE = "34b2fdc631f15469d34098461787b00bc1e601e0"
PREVIOUS = "8acd52baeb3615fb7bced803d34f589579fe4f62"
INTEGRATION = "ef05927ebabab6fdf7c6b9ee4d70190bf3b21554"
SNAPSHOT = "4b715ede2e0629b8baa53e2c5620e8fe9d3ec31f"
CORE = "bc3e03082883d4f6a92c44fa4941ded9d5fadd87"
INPUT = "f957acb7312fd3c383b908fcd4b2926a49d0f5abc58c95de254e6a26c4cbc579"
CONFLICT = re.compile(r"^<<<<<<< ours\n(.*?)^=======\n(.*?)^>>>>>>> theirs\n", re.M | re.S)


def git(root, *args):
    return subprocess.check_output(["git", *args], cwd=root)


def source_delta(desktop, snapshot):
    """Read the old desktop sources through a disposable index, never the live index."""
    with tempfile.TemporaryDirectory() as tmp:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(tmp) / "snapshot.index"))

        def index(*args):
            return subprocess.check_output(
                ["git", "-c", "core.safecrlf=false", "--work-tree=" + str(snapshot), *args],
                cwd=desktop, env=env,
            )

        index("read-tree", INTEGRATION)
        index("add", "--", "crates/bae-motion", "crates/bae-model", "crates/bae-ui-motion", "Cargo.lock")
        index("add", "-u", "--", "crates", "apps", "Cargo.toml")
        if index("write-tree").decode().strip() != SNAPSHOT:
            raise ValueError("The desktop source state differs from the v11 snapshot")
        return index("diff", "--cached", "--binary", "--full-index", PREVIOUS)


def classify_panels(desktop):
    # Preserve the upstream default denial. Desktop graph commands can carry
    # user WGSL, expressions or references outside a panel's project scope.
    panel = "crates/bae-script/src/panel.rs"
    source = (desktop / panel).read_text(encoding="utf-8")
    anchor = '        "project.solids_folder" =>'
    if source.count(anchor) != 1 or '"node_graph.apply"' in source:
        raise ValueError("Unexpected web panel policy; review the new host before adapting it")
    policy = '''        "effect_node.apply_modules"
        | "effect_node.configuration"
        | "effect_node.configuration_source"
        | "effect_node.connect"
        | "effect_node.describe"
        | "effect_node.disconnect"
        | "effect_node.inputs"
        | "effect_node.module"
        | "node_graph.apply"
        | "node_graph.bind"
        | "node_graph.canvas"
        | "node_graph.check_input"
        | "node_graph.layer_input"
        | "node_graph.route_image"
        | "node_graph.set_mode"
        | "node_graph.texture_sequence"
        | "node_graph.unbind" => Err("Native graph operations are not exposed to web panels"),
'''
    (desktop / panel).write_bytes(source.replace(anchor, policy + anchor).encode("utf-8"))
    git(desktop, "-c", "core.safecrlf=false", "add", "--", panel)


def resolve(desktop):
    """Complete only the known merge of the pinned desktop inputs."""
    if git(desktop, "rev-parse", "HEAD").decode().strip() != BASE:
        raise ValueError("This adapter targets the pinned dev commit only")
    keep = lambda up, downstream: up
    title = lambda up, downstream: up.replace("BAE {}", "BAE Enhanced {}")
    rules = {
        "apps/bae/src/acceptance/files_flow.rs": [title],
        "apps/bae/src/acceptance/i18n_retest.rs": [
            lambda up, down: up.replace("BAE {}", "BAE增强版 {}")
        ],
        "apps/bae/src/document.rs": [
            lambda up, down: up.replace("BAE <version>", "BAE Enhanced <version>"),
            lambda up, down: up.replace("bae_platform::APP_NAME", "tr(bae_platform::DISPLAY_NAME)"),
        ],
        "apps/bae/src/model_cli.rs": [keep],
        "apps/bae/src/shell/aex_dialog.rs": [
            lambda up, down: up + "    }\n}\n\n" + down
        ],
        "apps/bae/src/shell/mod.rs": [keep, keep],
        "apps/bae/src/ui/about.rs": [lambda up, down: up + "\n" + down],
        "crates/bae-anim/src/lib.rs": [
            lambda up, down: (
                "    EffectParams, chinese_param_names, curve_of, default_effect_names, dropdown_items,\n"
                "    effect_names, keyed_value, meet_effect, set_effect_params, value_range,\n"
            )
        ],
        "crates/bae-host/src/aep.rs": [
            lambda up, down: down.replace("if edited.is_none() {", "if edited.is_none() || left_out {")
        ],
        "crates/bae-ui-motion/src/effects/tests.rs": [
            lambda up, down: up + "}\n\n#[test]\n" + down
        ],
    }
    conflicts = git(desktop, "diff", "--name-only", "--diff-filter=U").decode().splitlines()
    if set(conflicts) != set(rules):
        raise ValueError(f"Unexpected conflict set, leaving files for manual integration: {conflicts}")
    edits = {}
    for path, methods in rules.items():
        text = (desktop / path).read_text(encoding="utf-8")
        if len(CONFLICT.findall(text)) != len(methods):
            raise ValueError(f"Unexpected conflict layout: {path}")
        choices = iter(methods)
        text = CONFLICT.sub(lambda m: next(choices)(*m.groups()), text)
        if path == "apps/bae/src/document.rs":
            text = text.replace("BAE {version} - ", "{product} {version} - ").replace(
                "let version = bae_platform::VERSION;",
                "let product = tr(bae_platform::DISPLAY_NAME);\n        let version = bae_platform::VERSION;",
            )
        edits[path] = text
    model = "crates/bae-model/Cargo.toml"
    edits[model] = (desktop / model).read_text(encoding="utf-8").replace(
        'bae-graph-core = { path = "../../../../.." }',
        'bae-graph-core = { path = "../../vendor/bae-graph-core" }',
    )
    edits["Cargo.toml"] = (desktop / "Cargo.toml").read_text(encoding="utf-8").replace(
        '    "vendor/epaint",', '    "vendor/bae-graph-core",\n    "vendor/epaint",', 1
    )
    archive = git(ROOT, "archive", "--format=zip", CORE, "--", "Cargo.toml", "LICENSE",
                  "src", "assets", "examples")
    vendor = desktop / "vendor/bae-graph-core"
    vendor.mkdir(exist_ok=False)
    with zipfile.ZipFile(io.BytesIO(archive)) as source:
        source.extractall(vendor)
    for path, text in edits.items():
        (desktop / path).write_bytes(text.encode("utf-8"))
    git(desktop, "-c", "core.safecrlf=false", "add", "--", *edits, "vendor/bae-graph-core")
    classify_panels(desktop)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("desktop", type=Path)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--delta", type=Path, help="Original v11 desktop source delta")
    source.add_argument("--snapshot", type=Path, help="Original v11 target/native/desktop directory")
    args = parser.parse_args()
    desktop = args.desktop.resolve()
    if (Path(git(desktop, "rev-parse", "--show-toplevel").decode().strip()).resolve() != desktop
            or git(desktop, "rev-parse", "HEAD").decode().strip() != BASE
            or git(desktop, "status", "--porcelain")
            or (desktop / "vendor/bae-graph-core").exists()):
        parser.error("Requires an unused, clean worktree at " + BASE)
    delta = (args.delta.read_bytes() if args.delta else
             source_delta(desktop, args.snapshot.resolve(strict=True)))
    if hashlib.sha256(delta).hexdigest() != INPUT:
        parser.error("Expected the original v11 desktop source delta, SHA-256 " + INPUT)
    result = subprocess.run(
        ["git", "-c", "merge.conflictStyle=merge", "apply", "--3way", "--whitespace=nowarn", "-"],
        cwd=desktop, input=delta,
    )
    if result.returncode != 1:
        raise RuntimeError("Unexpected merge result, stopping before conflict resolution")
    resolve(desktop)


if __name__ == "__main__":
    main()
