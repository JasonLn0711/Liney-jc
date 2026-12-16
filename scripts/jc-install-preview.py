"""Install or upgrade a private JC preview and register its GNOME launcher.

Run python3 scripts/jc-install-preview.py PREVIEW.deb TRUSTED_SHA256 [--autostart].
Use this for every user-local Ubuntu preview installation. Updates replace the
menu entry and icon together. The login link follows the menu automatically.
"""
import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("deb", type=Path)
parser.add_argument("sha256", help="Expected digest from the trusted build receipt")
parser.add_argument("--autostart", action="store_true", help="Enable login startup on first setup")
parser.add_argument("--prelogin-units", action="store_true", help="Stage the two optional systemd user units without enabling them")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
home = Path.home()
data = Path(os.environ.get("XDG_DATA_HOME") or home / ".local/share")
config = Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config")
app_id = "io.github.jasonln0711.LineyJC.Preview"
name = "liney-jc-preview"
version = re.fullmatch(r"LineyJC-Electron-Preview-([0-9]+(?:\.[0-9]+)*-jc\.[0-9]+)-amd64\.deb", args.deb.name)
if not version or any(c in str(home) for c in '\n\r"\\$%\x60') or '\n' in str(data):
    parser.error("Expected a JC amd64 preview and a desktop-safe install path")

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
    subprocess.run(["dpkg-deb", "-x", archive, tmp], check=True)
    binary, = (Path(tmp) / "opt").glob("*/" + name)
    if not target.exists():
        sandbox = Path("/usr/share/code/chrome-sandbox")
        if not sandbox.is_file() or sandbox.stat().st_uid or not sandbox.stat().st_mode & 0o4000:
            parser.error("A trusted system Chromium sandbox is required")
        bundled = binary.parent / "chrome-sandbox"
        bundled.rename(binary.parent / "chrome-sandbox.original")
        bundled.symlink_to(sandbox)
        binary.parent.chmod(0o700)
        binary.parent.rename(target)
    elif target.is_symlink() or any(digest(target / f) != digest(binary.parent / f)
                                    for f in (name, "resources/app.asar", "resources/app.asar.unpacked/electron/dist/engine.mjs")):
        parser.error("This version already exists with different contents")
if not os.access(exe, os.X_OK):
    parser.error("Preview executable unavailable")

icon = data / "icons/hicolor/512x512/apps" / (app_id + ".png")
menu = data / "applications" / (app_id + ".desktop")
startup = config / "autostart" / menu.name
icon.parent.mkdir(parents=True, exist_ok=True)
menu.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(dir=menu.parent) as tmp:
    staged = Path(tmp) / menu.name
    staged.write_text(f"""[Desktop Entry]
Type=Application
Name=Liney JC
Comment=Unofficial LINE chat client for Ubuntu
Comment[zh_TW]=非官方 LINE 桌面通訊軟體
Exec="{exe}"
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
            legacy.write_text(re.sub(r'(?m)^Exec=.*$', lambda _: f'Exec="{exe}"', old))
subprocess.run(["update-desktop-database", menu.parent], check=True)
print(menu, "->", exe)


units = config / "systemd/user"
prelogin = units / "liney-jc-prelogin.service"
marker = "# Managed by Liney JC Preview installer\n"
if args.prelogin_units or (prelogin.is_file() and not prelogin.is_symlink() and prelogin.read_text().startswith(marker)):
    units.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=units) as staging:
        staged_units = []
        for unit in ("liney-jc-prelogin.service", "liney-jc-handoff.service"):
            target_unit = units / unit
            if target_unit.is_symlink() or (target_unit.exists() and not target_unit.read_text().startswith(marker)):
                parser.error("Existing unmanaged user unit: " + unit)
            template = (target / "resources/systemd" / unit).read_text()
            path = Path(staging) / unit
            path.write_text(marker + template.replace("%h/.local/bin/liney-jc-preview", f'"{exe}"'))
            staged_units.append(path)
        subprocess.run(["systemd-analyze", "--user", "verify", *staged_units], check=True)
        for path in staged_units:
            path.replace(units / path.name)
        print("Staged pre-login units in", units)
