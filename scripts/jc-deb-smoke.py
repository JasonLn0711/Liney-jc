"""Exercise a locally built preview DEB in a disposable home, without installing it."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

if len(sys.argv) != 2 or not __debug__:
    sys.exit("Usage: python3 scripts/jc-deb-smoke.py PREVIEW.deb")
deb = Path(sys.argv[1]).resolve()
root = Path(__file__).resolve().parents[1]
def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

with tempfile.TemporaryDirectory(prefix="jc-deb-") as folder:
    base = Path(folder)
    subprocess.run(["dpkg-deb","--extract",deb,folder], check=True)
    exe, = (base/"opt").glob("*/liney-jc-preview")
    unpacked = exe.parent / "resources/app.asar.unpacked"
    native = unpacked / "electron/native"
    assert digest(exe) == digest(root/"node_modules/electron/dist/electron")
    def runtime_files(directory):
        return {str(f.relative_to(directory)):digest(f) for f in directory.rglob("*")
                if f.suffix in (".js",".cjs",".mjs") and "node_modules" not in f.relative_to(directory).parts}
    for package in ("@evex/linejs","@evex-dev/linejs-types"):
        approved = runtime_files(root/"node_modules"/package)
        assert approved and approved == runtime_files(unpacked/"node_modules"/package)
        print("Verified packaged JS", package, len(approved))
    expected = json.loads((root/"electron/native/jc-integrity.json").read_text())
    assert json.loads((native/"jc-integrity.json").read_text()) == expected
    for name, checksum in expected.items():
        assert digest(native/name) == checksum and not ((native/name).stat().st_mode & 0o022)
    assert digest(unpacked/"electron/dist/engine.mjs") == digest(root/"electron/dist/engine.mjs")
    assert not list(unpacked.rglob("evex__loose-types"))
    assert not list(unpacked.rglob("evex__linejs-types"))
    assert not any(p.name in {"session-v2.enc","liney.sqlite","auth.json",".env","protected-v3.json"}
                   for p in unpacked.rglob("*"))
    # Unprivileged extraction does not install a setuid helper. Reuse the same
    # trusted root-owned Chromium sandbox as the development test on Ubuntu.
    sandbox = Path("/usr/share/code/chrome-sandbox")
    bundled = exe.parent/"chrome-sandbox"
    if sandbox.is_file() and sandbox.stat().st_uid == 0 and sandbox.stat().st_mode & 0o4000:
        bundled.rename(exe.parent/"chrome-sandbox.original")
        bundled.symlink_to(sandbox)
        print("Extracted test copy uses the host setuid Chromium sandbox")
    home = base/"scratch"
    home.mkdir(mode=0o700)
    env = dict(HOME=str(home),PATH=os.environ["PATH"],XDG_RUNTIME_DIR=str(home),
               LINEY_ELECTRON_SMOKE="1", LINEY_ELECTRON_SMOKE_SKIP_SHORTCUT_INPUT="1")
    for n in ("DATA","CONFIG","CACHE","STATE"):
        env["XDG_"+n+"_HOME"] = str(home/n)
    script = """printf %s synthetic | gnome-keyring-daemon --unlock --components=secrets >/dev/null
gnome-keyring-daemon --start --components=secrets >/dev/null
exec "$@"
"""
    result = subprocess.run(["timeout","35s","dbus-run-session","--","sh","-ec",script,
                             "private","xvfb-run","-a",str(exe)],env=env,cwd=home,capture_output=True,text=True)
    if result.returncode:
        sys.exit((result.stderr + result.stdout)[-1600:])
    check, = [json.loads(s.split("=",1)[1]) for s in result.stdout.splitlines()
              if s.startswith("LINEY_ELECTRON_SMOKE_RESULT=")]
    assert all(check[k] for k in ("authDialog","bridge","enginePong","sandboxed","updatesDisabled"))
    assert check["channel"] == "preview" and not check["temporary"] and not check["cspViolations"]
    protected, = home.rglob("protected-v3.json")
    db = protected.parent / "liney.sqlite"
    assert db.is_file() and db.stat().st_size > 512 and not db.read_bytes().startswith(b"SQLite format 3")
    print("JC preview package smoke passed", digest(deb))
