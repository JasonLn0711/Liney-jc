"""Isolated Linux feasibility build. Never replace the installed helper set."""
from pathlib import Path
import hashlib
import os
import shutil
import subprocess
import sys
import tarfile
import tomllib

REVISION = "944776737777e12d042f64be88c90ec45e957a62"
if len(sys.argv) != 2:
    sys.exit("Usage: python3 scripts/jc-rebuild.py NEW_DIRECTORY")
root = Path(sys.argv[1]).resolve()
root.mkdir(mode=0o700)
archive = root / "source.tar"
with archive.open("wb") as output:
    subprocess.run(["git", "archive", REVISION, "native", "src-tauri"], stdout=output, check=True)
with tarfile.open(archive) as src:
    src.extractall(root, filter="data")
# Retain the three helper entrypoints and feature definitions, omit unrelated
# Tauri UI dependencies and build script. Rust sources remain byte-identical.
original = root / "src-tauri"
sidecars = root / "sidecars"
sidecars.mkdir()
shutil.copytree(original / "src", sidecars / "src")
shutil.copyfile(original / "Cargo.lock", sidecars / "Cargo.lock")
manifest = (original / "Cargo.toml").read_text()
manifest = manifest[:manifest.index("[lib]")] + "autobins = false\nautolib = false\n" + manifest[manifest.index("[features]"):]
manifest = manifest[:manifest.index("[build-dependencies]")] + manifest[manifest.index("[dependencies]"):]
manifest = "".join(line for line in manifest.splitlines(True) if not line.startswith(
    ("default-run", "tauri", "gtk =", "notify-rust =", "log =")))
(sidecars / "Cargo.toml").write_text(manifest)
env = dict(os.environ, CARGO_TARGET_DIR=str(root / "target"))
features = ["--features", "audio-sidecar,media-sidecar,screen-sidecar"]

def packages(directory):
    lock = tomllib.loads((directory / "Cargo.lock").read_text())
    return {(x["name"], x["version"], x.get("source"), x.get("checksum")) for x in lock["package"]}

# Fetching metadata prunes unused Tauri crates. Reject any new version or
# checksum before running build scripts. The final builds use --locked.
subprocess.run(["cargo", "metadata", "--format-version=1", *features], cwd=sidecars, env=env,
               stdout=subprocess.DEVNULL, check=True)
extra = packages(sidecars) - packages(original)
if extra:
    sys.exit("Unexpected crate change after pruning: " + str(extra))
for directory in (sidecars, root / "native/liney-screen-x11", root / "native/liney-screen-wayland"):
    subprocess.run(["cargo", "build", "--bins", "--locked", "--release", "--jobs", "3",
                    *(features if directory == sidecars else [])], cwd=directory, env=env, check=True)
for name in ("media", "audio", "screen", "screen-wayland", "screen-x11"):
    path = root / "target/release" / ("liney-" + name)
    print(hashlib.sha256(path.read_bytes()).hexdigest(), path.name, flush=True)
