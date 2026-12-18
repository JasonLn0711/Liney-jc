"""Install or upgrade a private JC preview and register its GNOME launcher.

Run python3 scripts/jc-install-preview.py PREVIEW.deb TRUSTED_SHA256 [--autostart].
Use this for every user-local Ubuntu preview installation. Updates replace the
menu entry and icon together. The login link follows the menu automatically.
"""
import argparse
import contextlib
import fcntl
import json
import sys
import time
import hashlib
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("deb", type=Path, nargs="?")
parser.add_argument("sha256", nargs="?", help="Expected digest from the trusted build receipt")
parser.add_argument("--autostart", action="store_true", help="Enable login startup on first setup")
parser.add_argument("--prelogin-units", action="store_true", help="Stage the two optional systemd user units without enabling them")
actions = parser.add_mutually_exclusive_group()
actions.add_argument("--check", action="store_true", help="Check launcher and CLI without changing anything")
actions.add_argument("--install-cli", action="store_true", help="Install optional per-user CLI links")
actions.add_argument("--remove-cli", action="store_true", help="Remove managed links only, retaining profile and grants")
actions.add_argument("--stage-only", action="store_true", help="Verify and unpack without changing launchers")
parser.add_argument("--trusted-key", type=Path, help="Verify adjacent .sha256.sig with this independent public PEM key")
parser.add_argument("--no-progress", action="store_true")
parser.add_argument("--json", action="store_true")
args = parser.parse_args()
started = time.monotonic()
def progress(message):
    if not args.no_progress:
        print(f"[{time.monotonic()-started:.1f}s] {message}", file=sys.stderr, flush=True)
def result(**values):
    print(json.dumps(values) if args.json else " ".join(f"{k}={v}" for k,v in values.items()))
root = Path(__file__).resolve().parents[1]
home = Path.home()
data = Path(os.environ.get("XDG_DATA_HOME") or home / ".local/share")
config = Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config")
app_id = "io.github.jasonln0711.LineyJC.Preview"
name = "liney-jc-preview"
arch = subprocess.check_output(["dpkg", "--print-architecture"], text=True).strip()
if arch not in ("amd64", "arm64"):
    parser.error("Unsupported host architecture")
base = home / ".local/opt"
current = base / "liney-jc-current"
cli = current / "resources/automation/liney"
links = [home / ".local/bin" / n for n in ("liney-jc", "liney")]
def owned(path):
    return path.is_symlink() and path.readlink() == cli
if args.check:
    ok = (current / name).is_file()
    result(desktop=ok, arch=arch, cli=[p.name for p in links if owned(p) and p.is_file()])
    sys.exit(0 if ok else 1)
base.mkdir(mode=0o700, parents=True, exist_ok=True)
lock = os.open(base, os.O_RDONLY | os.O_DIRECTORY)
try:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    parser.error("Another installer is running")
if args.remove_cli:
    removed = []
    for link in links:
        if owned(link):
            link.unlink()
            removed.append(link.name)
    result(removed=removed, grants="unchanged")
    sys.exit()
if not args.deb or not (args.sha256 or args.trusted_key):
    parser.error("Supply a DEB and its independently trusted SHA-256")
version = re.fullmatch(r"LineyJC-Electron-Preview-([0-9]+(?:\.[0-9]+)*-jc\.[0-9]+)-" + arch + r"\.deb", args.deb.name)
if not version or any(c in str(home) for c in '\n\r"\\$%\x60') or '\n' in str(data):
    parser.error("Expected a matching architecture and desktop-safe install path")
if args.trusted_key:
    receipt = args.deb.with_suffix(".deb.sha256")
    payload = receipt.read_bytes()
    subprocess.run(["openssl", "dgst", "-sha256", "-verify", args.trusted_key,
                    "-signature", str(receipt) + ".sig"], input=payload,
                   stdout=subprocess.DEVNULL, check=True)
    signed = payload[:64].decode("ascii")
    if payload != (signed + "  " + args.deb.name + "\n").encode() or args.sha256 not in (None, signed):
        parser.error("Signed receipt does not match requested artifact")
    args.sha256 = signed
if not re.fullmatch("[0-9a-f]{64}", args.sha256):
    parser.error("Invalid SHA-256")
if os.path.lexists(current) and not (current.is_symlink() and current.readlink().parent == base and
        re.fullmatch(r"liney-jc-preview-\d+\.\d+\.\d+-jc\.\d+", current.readlink().name)):
    parser.error("Unmanaged current pointer")
progress("Verifying package and architecture")
def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

target = home / ".local/opt" / (name + "-" + version[1])
exe = target / name
target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
    archive = Path(tmp) / "preview.deb"
    shutil.copyfile(args.deb, archive)
    if digest(archive) != args.sha256:
        parser.error("Package checksum mismatch")
    for field, expected in (("Architecture", arch), ("Package", name), ("Version", version[1])):
        value = subprocess.check_output(["dpkg-deb", "-f", archive, field], text=True).strip()
        if field == "Version":
            value = value.replace("~jc.", "-jc.")
        if value != expected:
            parser.error("Package metadata mismatch: " + field)
    progress("Extracting to private staging directory")
    if shutil.disk_usage(tmp).free < args.deb.stat().st_size * 4:
        parser.error("Insufficient staging space. Keep the existing installation.")
    subprocess.run(["dpkg-deb", "-x", archive, tmp], check=True)
    binary, = (Path(tmp) / "opt").glob("*/" + name)
    machine = 183 if arch == "arm64" else 62
    native = binary.parent / "resources/app.asar.unpacked/electron/native"
    manifest = json.loads((native / "jc-integrity.json").read_text())
    required = {"jc-wallet","liney-audio","liney-media","liney-screen","liney-screen-x11","liney-screen-wayland","jc-sqlite.node"}
    if int(version[1].rsplit(".", 1)[1]) >= 14:
        required.add("jc-image")
        tools = binary.parent / "resources/automation"
        for module in ("session-cli.mjs", "session-wire.mjs", "session.mjs", "session.d.mts"):
            if (tools / module).is_symlink() or not (tools / module).is_file():
                parser.error("Incomplete session package")
    if set(manifest) != required:
        parser.error("Incomplete helper manifest")
    for file in [binary, *(native / key for key in required)]:
        if file.is_symlink() or not file.is_file() or file.stat().st_mode & 0o022:
            parser.error("Unsafe native file")
        with file.open("rb") as fh:
            header = fh.read(20)
        if header[:6] != b"\x7fELF\x02\x01" or int.from_bytes(header[18:20],"little") != machine:
            parser.error("ELF architecture mismatch")
        if file != binary and digest(file) != manifest[file.name]:
            parser.error("Native manifest mismatch")
    candidates = [Path(path) for path in ("/usr/lib/chromium/chrome-sandbox", "/usr/share/code/chrome-sandbox",
                                            "/opt/google/chrome/chrome-sandbox","/opt/brave.com/brave/chrome-sandbox")]
    sandbox = next((f for f in candidates if f.is_file() and not f.is_symlink() and
                    f.stat().st_uid == 0 and f.stat().st_mode & 0o4000 and
                    not f.stat().st_mode & 0o022 and os.access(f, os.X_OK)), None)
    if not sandbox:
        parser.error("No trusted system Chromium sandbox. Keep the previous build active.")
    if not os.path.lexists(target):
        bundled = binary.parent / "chrome-sandbox"
        bundled.rename(binary.parent / "chrome-sandbox.original")
        bundled.symlink_to(sandbox)
        binary.parent.chmod(0o700)
        binary.parent.rename(target)
    elif (target.is_symlink() or not (target / "chrome-sandbox").is_symlink()
          or (target / "chrome-sandbox").readlink() not in candidates
          or (target / "chrome-sandbox").resolve() != sandbox
          or any((target / f).is_symlink() or digest(target / f) != digest(binary.parent / f)
                 for f in (file.relative_to(binary.parent) for file in binary.parent.rglob("*")
                           if file.is_file() and file != binary.parent / "chrome-sandbox"))):
        parser.error("This version already exists with different contents")
if not os.access(exe, os.X_OK):
    parser.error("Preview executable unavailable")

if args.stage_only:
    result(staged=str(exe), profile="untouched")
    sys.exit()
if (args.install_cli or any(owned(link) for link in links)) and not os.access(target / "resources/automation/liney", os.X_OK):
    parser.error("This older build lacks the CLI launcher. Use --remove-cli before rolling back")
icon = data / "icons/hicolor/512x512/apps" / (app_id + ".png")
menu = data / "applications" / (app_id + ".desktop")
startup = config / "autostart" / menu.name
units = config / "systemd/user"
legacy = startup.with_name(name + ".desktop")
prelogin = units / "liney-jc-prelogin.service"
marker = "# Managed by Liney JC Preview installer\n"
managed_units = args.prelogin_units or (prelogin.is_file() and not prelogin.is_symlink() and prelogin.read_text().startswith(marker))
launcher = base / "liney-jc-launch"
if managed_units and (launcher.is_symlink() or (launcher.exists() and not launcher.read_text().startswith("#!/bin/sh\n" + marker))):
    parser.error("Unmanaged Preview launcher")
desktop_target = launcher if managed_units else current / name
if menu.is_symlink() or icon.is_symlink() or (menu.exists() and not any(
        line == f'Exec="{launcher}"' or (line.startswith(f'Exec="{base}/liney-jc-') and line.endswith('/liney-jc-preview"'))
        for line in menu.read_text().splitlines())):
    parser.error("Unmanaged desktop entry")
if icon.exists() and not menu.exists():
    parser.error("Unmanaged desktop icon")
paths = [menu, icon, startup, legacy, current]
if managed_units:
    paths.extend([launcher, prelogin, units / "liney-jc-handoff.service"])
if args.install_cli:
    for link in links:
        if owned(link):
            continue
        if os.path.lexists(link) or shutil.which(link.name):
            progress(f"Existing {link.name} left unchanged")
        else:
            paths.append(link)

@contextlib.contextmanager
def rollback_on_error():
    before = {}
    for path in paths:
        if path.is_symlink():
            before[path] = path.readlink()
        elif path.is_file():
            before[path] = (path.read_bytes(), path.stat().st_mode & 0o777)
        elif not os.path.lexists(path):
            before[path] = None
        else:
            parser.error("Unexpected launcher type")
    try:
        yield
    except BaseException:
        progress("Restoring previous launchers")
        for path, value in reversed(list(before.items())):
            if value is None:
                path.unlink(missing_ok=True)
                continue
            with tempfile.TemporaryDirectory(dir=path.parent) as folder:
                saved = Path(folder) / "saved"
                if isinstance(value, Path):
                    saved.symlink_to(value)
                else:
                    saved.write_bytes(value[0])
                    saved.chmod(value[1])
                saved.replace(path)
        raise

progress("Updating managed launchers; active sessions will keep running")
with rollback_on_error():
    if managed_units:
        # XDG startup can run before (or without) graphical-session-pre.target.
        with tempfile.TemporaryDirectory(dir=base) as tmp:
            script = Path(tmp) / launcher.name
            script.write_text(f"""#!/bin/sh
{marker}state=$(/usr/bin/timeout 3 /usr/bin/systemctl --user show -p ActiveState --value liney-jc-prelogin.service 2>/dev/null)
case "$state" in
active|activating|deactivating|reloading)
    /usr/bin/timeout 20 /usr/bin/systemctl --user stop liney-jc-prelogin.service || exit 1
    ;;
esac
exec {shlex.quote(str(current / name))}
""")
            script.chmod(0o700)
            script.replace(launcher)
    icon.parent.mkdir(parents=True, exist_ok=True)
    menu.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=menu.parent) as tmp:
        staged = Path(tmp) / menu.name
        staged.write_text(f"""[Desktop Entry]
Type=Application
Name=Liney JC
Comment=Unofficial LINE chat client for Ubuntu
Comment[zh_TW]=非官方 LINE 桌面通訊軟體
Exec="{desktop_target}"
Icon={icon}
Terminal=false
Categories=Network;InstantMessaging;Chat;
Keywords=LINE;Liney;JC;Chat;
StartupWMClass={app_id}
X-GNOME-Autostart-enabled=true
""")
        subprocess.run(["desktop-file-validate", staged], check=True)
        with tempfile.NamedTemporaryFile(dir=icon.parent, delete=False) as png:
            png.write((root / "branding/icons/icon.png").read_bytes())
        os.replace(png.name, icon)
        staged.replace(menu)
    if args.autostart and not startup.is_symlink() and not startup.exists():
        startup.parent.mkdir(parents=True, exist_ok=True)
        startup.symlink_to(menu)
    # Older Preview builds also wrote their own desktop entry with an absolute path.
    legacy = startup.with_name(name + ".desktop")
    if legacy.is_file() and not legacy.is_symlink():
        old = legacy.read_text()
        managed = re.fullmatch(r'\[Desktop Entry\]\nType=Application\nName=Liney JC\nExec="' +
                               re.escape(str(target.parent)) + r'/liney-jc-preview-[0-9.]+-jc\.[0-9]+/liney-jc-preview"\nX-GNOME-Autostart-enabled=true\nTerminal=false\n', old)
        if managed:
            if startup.is_symlink() and startup.resolve() == menu.resolve():
                legacy.unlink()
            else:
                legacy.write_text(re.sub(r'(?m)^Exec=.*$', lambda _: f'Exec="{desktop_target}"', old))

    with tempfile.TemporaryDirectory(dir=base) as folder:
        pointer = Path(folder) / "next"
        pointer.symlink_to(target)
        pointer.replace(current)
    if managed_units:
        units.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=units) as staging:
            staged_units = []
            # Keep the installer's handoff fixes when reinstalling an older DEB.
            templates = root / "packaging/systemd"
            if not templates.is_dir():
                templates = target / "resources/systemd"
            for unit in ("liney-jc-prelogin.service", "liney-jc-handoff.service"):
                target_unit = units / unit
                if target_unit.is_symlink() or (target_unit.exists() and not target_unit.read_text().startswith(marker)):
                    parser.error("Existing unmanaged user unit: " + unit)
                template = (templates / unit).read_text()
                path = Path(staging) / unit
                path.write_text(marker + template.replace("%h/.local/bin/liney-jc-preview", f'"{current / name}"'))
                staged_units.append(path)
            # Verification may bind systemd/private. Keep it off the live user bus.
            subprocess.run(["systemd-analyze", "--user", "verify", *staged_units], check=True,
                           env={**os.environ, "XDG_RUNTIME_DIR": staging, "DBUS_SESSION_BUS_ADDRESS": f"unix:path={staging}/absent"})
            for path in staged_units:
                path.replace(units / path.name)
            progress("Staged pre-login units")
    for link in links:
        if link in paths:
            link.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            link.symlink_to(cli)
    subprocess.run(["update-desktop-database", menu.parent], check=True)
    if (current / name).resolve() != exe or not os.access(exe, os.X_OK):
        parser.error("Launcher validation failed")
result(version=version[1], arch=arch, launcher=str(menu), cli=[p.name for p in links if owned(p)])
