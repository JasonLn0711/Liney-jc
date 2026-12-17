"""Package a native electron-builder Preview directory for jc-install-preview.py."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
out = root / "release-electron"
arch = subprocess.check_output(["dpkg", "--print-architecture"], text=True).strip()
source = out / {"arm64": "linux-arm64-unpacked", "amd64": "linux-unpacked"}[arch]
version = json.loads((root / "package.json").read_text())["version"]
deb = out / f"LineyJC-Electron-Preview-{version}-{arch}.deb"
with tempfile.TemporaryDirectory(dir=out) as temp:
    stage = Path(temp)
    dest = stage / "opt/LineyJCPreview"
    shutil.copytree(source, dest, symlinks=True)
    (stage / "DEBIAN").mkdir()
    (stage / "DEBIAN/control").write_text(
        f"Package: liney-jc-preview\nVersion: {version}\nArchitecture: {arch}\n"
        "Maintainer: JasonLn0711\nDescription: Liney JC Preview for user-local installation\n")
    subprocess.run(["dpkg-deb", "--root-owner-group", "-Zzstd", "-z3", "--build", stage, deb], check=True)
with deb.open("rb") as stream:
    receipt = hashlib.file_digest(stream, "sha256").hexdigest() + "  " + deb.name + "\n"
deb.with_suffix(".deb.sha256").write_text(receipt)
print(receipt, end="")
