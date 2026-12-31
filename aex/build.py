"""Build the Windows x64 panel and controller with a local After Effects SDK."""
from __future__ import annotations

import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
SYS_LIBS = ["kernel32.lib", "user32.lib", "gdi32.lib", "gdiplus.lib", "comctl32.lib"]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", default=os.getenv("AE_SDK_ROOT"), type=Path,
                        help="AfterEffectsSDK directory containing Examples")
    parser.add_argument("--out", type=Path, default=ROOT.parent / "target" / "aex")
    parser.add_argument("--cxx", default="cl.exe", help="cl.exe or clang-cl.exe")
    parser.add_argument("--linker", default="link.exe", help="link.exe or lld-link.exe")
    parser.add_argument("--rc", default="rc.exe", help="rc.exe or llvm-rc.exe")
    parser.add_argument("--test", action="store_true", help="run model and Win32 panel tests")
    parser.add_argument("--ae2020", action="store_true",
                        help="build the AE 17.0 controller and panel in an isolated ae2020 directory")
    parser.add_argument("--frame-probe", action="store_true",
                        help="only build the opt-in AE frame test in a separate folder")
    parser.add_argument("--tests-only", action="store_true", help="run SDK-free tests only")
    args = parser.parse_args()
    if args.ae2020 and (args.tests_only or args.frame_probe):
        parser.error("Use --ae2020 for a full build, optionally with --test.")
    if args.frame_probe and (args.tests_only or args.test):
        parser.error("Use --frame-probe on its own.")
    if sys.platform != "win32":
        parser.error("Use a Windows x64 developer command prompt.")
    out = args.out.resolve()
    if args.frame_probe:
        out /= "frame-test"
    elif args.ae2020:
        out /= "ae2020"
    out.mkdir(exist_ok=True, parents=True)

    def tool(name: str) -> str:
        found = shutil.which(name)
        if not found:
            parser.error(f"Missing tool: {name}")
        return str(Path(found).resolve())

    def run(*cmd: str | Path, redirect: str | None = None) -> None:
        print("  ", Path(cmd[0]).name, str(cmd[-1]), flush=True)
        if redirect:
            with (out / redirect).open("wb") as f:
                subprocess.run(cmd, cwd=out, stdout=f, check=True)
        else:
            subprocess.run(cmd, cwd=out, check=True)

    cxx, linker = tool(args.cxx), tool(args.linker)
    flags = ["/nologo", "/DMSWindows", "/DWIN32", "/D_WINDOWS", "/DNOMINMAX",
             "/DWIN32_LEAN_AND_MEAN", "/DUNICODE", "/D_UNICODE"]
    if "clang-cl" in Path(cxx).name.lower():
        flags.append("--target=x86_64-pc-windows-msvc")
    if args.ae2020:
        flags.append("/DBAE_AE2020")
    common = [*flags, "/c", "/std:c++20", "/utf-8", "/EHsc", "/W4", "/WX", "/O2",
              "/MT", "/GS", "/Gy", "/DNDEBUG", f"/I{ROOT / 'src'}"]
    link = ["/nologo", "/MACHINE:X64", "/INCREMENTAL:NO", "/DYNAMICBASE", "/NXCOMPAT",
            "/OPT:REF", "/OPT:ICF"]

    def compile_cpp(src: str, obj: str, *extra: str) -> str:
        run(cxx, *common, *extra, f"/Fo{obj}.obj", ROOT / src)
        return f"{obj}.obj"

    core = [compile_cpp(f"src/{module}.cpp", module) for module in ("graph", "edit")]
    panel = [] if args.frame_probe else [compile_cpp(f"src/{module}.cpp", module) for module in ("view", "panel")]
    if args.test or args.tests_only:
        for test, objects in [("core", core), ("view", [*core, *panel])]:
            runner = f"test-{test}.exe"
            obj = compile_cpp(f"tests/{test}.cpp", "test-" + test)
            run(linker, *link, *objects, obj, *SYS_LIBS, "/out:" + runner)
            run(out / runner)
    if args.tests_only:
        return
    if not args.sdk:
        parser.error("Pass --sdk or set AE_SDK_ROOT to your local After Effects SDK.")
    examples = args.sdk.resolve()
    if (examples / "Examples").is_dir():
        examples /= "Examples"
    headers = examples / "Headers"
    pipl = examples / "Resources" / "PiPLtool.exe"
    if not pipl.is_file() or not (headers / "AE_GeneralPlug.h").is_file():
        parser.error("The SDK needs Examples/Headers and Examples/Resources/PiPLtool.exe.")
    extra = [f"/external:I{headers}", f"/external:I{headers / 'SP'}",
             f"/external:I{examples / 'Util'}", "/external:W0"]
    host = compile_cpp("src/host.cpp", "host", *extra)
    if args.frame_probe:
        fixture = compile_cpp("tests/frames.cpp", "frames", *extra)
        targets = [("frames", [*core, host, fixture])]
    else:
        plugin_entry = compile_cpp("src/plugin.cpp", "plugin", *extra)
        control = compile_cpp("src/controls.cpp", "controls", *extra)
        targets = [("BAE Enhanced", [*core, *panel, host, plugin_entry]),
                   ("BAE Controls", [core[0], control])]

    rc = tool(args.rc)
    for name, objects in targets:
        stem = name.replace(" ", "")
        resources = ROOT / ("tests" if args.frame_probe else "resources")
        run(cxx, *flags, "/EP", "/TC", f"/I{headers}", resources / f"{stem}.r",
            redirect=f"{stem}.rr")
        run(pipl, f"{stem}.rr", f"{stem}.rrc")
        run(cxx, *flags, "/EP", "/TC", f"{stem}.rrc", redirect=f"{stem}.rc")
        run(rc, f"/fo{stem}.res", f"{stem}.rc")
        plugin = out / f"{name}.aex"
        run(linker, *link, "/DLL", *objects, f"{stem}.res", *SYS_LIBS,
            f"/implib:{stem}.lib", "/out:" + plugin.name)
        print(f"{hashlib.sha256(plugin.read_bytes()).hexdigest()}  {plugin}", flush=True)
    if args.test:
        entry = compile_cpp("tests/entry.cpp", "test-entry", *extra)
        run(linker, *link, entry, core[0], *SYS_LIBS, "/out:test-entry.exe")
        run(out / "test-entry.exe")


if __name__ == "__main__":
    main()
