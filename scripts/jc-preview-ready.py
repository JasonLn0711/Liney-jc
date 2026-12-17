"""Compare login readiness in two disposable copies of verified JC Preview builds."""
import argparse
import json
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import sys
import tempfile


# Keep the package smoke assertions. Observe the first subsequent frame with
# a usable login control and the preload bridge. Never log page content.
anchor = 'win.webContents.once("did-finish-load",()=>{'
probe = """
    win.webContents.once("did-finish-load",async()=>{
      await win.webContents.executeJavaScript(
        'new Promise(resolve=>requestAnimationFrame(function check(){ if(window.lineyDesktop?.sandboxed && document.querySelector(".auth-modal button:enabled")) requestAnimationFrame(()=>resolve(true)); else requestAnimationFrame(check) }))'
      );
      console.log("JC_LOGIN_READY="+Math.round(process.uptime()*1000));
    });
"""


def instrument(exe, target):
    if not exe.is_file() or not os.access(exe, os.X_OK) or exe.name != "liney-jc-preview":
        raise ValueError("Supply a staged Preview executable for each build")
    shutil.copytree(exe.parent, target, symlinks=True)
    resources = target / "resources"
    app = resources / "app"
    asar = Path(__file__).resolve().parents[1] / "node_modules/.bin/asar"
    subprocess.run([asar, "extract", resources / "app.asar", app], check=True, timeout=60)
    shutil.copytree(resources / "app.asar.unpacked", app, dirs_exist_ok=True)
    (resources / "app.asar").rename(resources / "original.asar")
    main = app / "electron/main.mjs"
    if main.is_symlink() or not main.resolve().is_relative_to(target.resolve()):
        raise ValueError("Expected a private copy of the Electron entry point")
    text = main.read_text()
    if text.count(anchor) != 1:
        raise ValueError("Check the smoke entry point before measuring this version")
    main.write_text(text.replace(anchor, probe + anchor))
    return target / exe.name


def measure(binary, home):
    env = dict(HOME=home, XDG_RUNTIME_DIR=home, LINEY_JC_TEST_ROOT=home,
               DBUS_SESSION_BUS_ADDRESS=f"unix:path={home}/absent", LINEY_DISABLE_AUTO_RESTORE="1",
               LINEY_ELECTRON_SMOKE="1", LINEY_ELECTRON_SMOKE_SKIP_SHORTCUT_INPUT="1",
               **{k: os.environ[k] for k in ("PATH", "DISPLAY", "XAUTHORITY")})
    run = subprocess.run([binary], env=env, cwd=home, check=True, timeout=35, text=True, capture_output=True)
    lines = run.stdout.splitlines()
    marks = [int(s.split("=", 1)[1]) for s in lines if s.startswith("JC_LOGIN_READY=")]
    results = [json.loads(s.split("=", 1)[1]) for s in lines if s.startswith("LINEY_ELECTRON_SMOKE_RESULT=")]
    if len(marks) != 1 or len(results) != 1:
        raise RuntimeError("Missing or duplicate readiness evidence")
    smoke = results[0]
    if not (smoke["authDialog"] and smoke["enginePong"] and smoke["sandboxed"] and not smoke["cspViolations"]):
        raise RuntimeError("Login, Worker or sandbox checks failed")
    return marks[0]


def main():
    parser = argparse.ArgumentParser(
        description=__doc__,
        epilog="Use xvfb-run -a python3 scripts/jc-preview-ready.py OLD_EXECUTABLE NEW_EXECUTABLE",
    )
    parser.add_argument("old", type=Path)
    parser.add_argument("new", type=Path)
    parser.add_argument("--pairs", type=int, default=10, help="Fresh + repeat pairs per version (default: 10)")
    parser.add_argument("--no-progress", action="store_true", help="Print only the final JSON on success")
    args = parser.parse_args()
    if args.pairs < 1 or not os.environ.get("DISPLAY") or not os.environ.get("XAUTHORITY"):
        parser.error("Use xvfb-run -a and a positive pair count")
    os.umask(0o077)
    samples = {key: [] for key in ("oldFresh", "oldRepeat", "newFresh", "newRepeat")}
    with tempfile.TemporaryDirectory(prefix="jc-start-") as tmp:
        builds = {key: instrument(getattr(args, key).resolve(), Path(tmp) / key) for key in ("old", "new")}
        for i in range(args.pairs):
            for version in (("old", "new") if i % 2 == 0 else ("new", "old")):
                with tempfile.TemporaryDirectory(prefix="jc-login-") as profile:
                    for mode in ("Fresh", "Repeat"):
                        samples[version + mode].append(measure(builds[version], profile))
            if not args.no_progress:
                print(f"Verified login pairs · {i + 1}/{args.pairs} per build", file=sys.stderr, flush=True)
    print(json.dumps({"ms": samples, "medianMs": {k: statistics.median(v) for k, v in samples.items()}}))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        sys.exit(f"Startup check failed · {error}")
    except KeyboardInterrupt:
        sys.exit(130)
