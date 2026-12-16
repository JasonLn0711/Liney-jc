"""Read-only comparison of pinned helpers with an isolated jc-rebuild.py result."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tomllib

if len(sys.argv) != 2:
    sys.exit("Usage: python3 scripts/jc-native-review.py REBUILD_DIRECTORY")
work = Path(sys.argv[1]).resolve()
pins = json.loads(Path("scripts/jc-helper-pins.json").read_text())

def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()

def details(path):
    def elf(option):
        return subprocess.check_output(["readelf", "-W", option, path], text=True)
    header, program, links = elf("-h"), elf("-l"), elf("-d")
    assert "X86-64" in header and "ELF64" in header and "DYN " in header
    stack = next(line for line in program.splitlines() if "GNU_STACK" in line)
    return dict(sha256=sha(path), bytes=path.stat().st_size, arch="x86_64",
                pie="DYN " in header, nonExecutableStack="RWE" not in stack,
                relro="GNU_RELRO" in program, bindNow="BIND_NOW" in links or "NOW PIE" in links,
                sharedLibraries=sorted(re.findall(r"NEEDED.*?\[(.*?)\]", links)),
                cliFlags=sorted(set(re.findall(r"--liney-[a-z-]{3,60}", path.read_bytes().decode("ascii", "ignore")))))

data = dict(upstream="944776737777e12d042f64be88c90ec45e957a62",
            archiveSHA256="59c54186bf58c655918e624de19956d4c483032f59432a1a2e4bd9fc25b1a834",
            rustc=subprocess.check_output(["rustc","-V"], text=True).strip(), helpers={}, cargoLocks={})
for name, pin in pins.items():
    original = details(Path("electron/native") / name)
    assert original["sha256"] == pin
    rebuilt = details(work / "target/release" / name)
    part = name.removeprefix("liney-")
    sources = (["native/" + name + "/src/main.rs"] if part.startswith("screen-") else
               ["src-tauri/src/bin/" + name + ".rs", "src-tauri/src/" + part + "_helper.rs"])
    data["helpers"][name] = dict(sources={s:sha(work / s) for s in sources}, pinned=original, rebuilt=rebuilt,
                                 identical=original["sha256"] == rebuilt["sha256"])
for base in ("native/liney-screen-wayland","native/liney-screen-x11","sidecars"):
    lock = work / base / "Cargo.lock"
    crates = tomllib.loads(lock.read_text())["package"]
    data["cargoLocks"][base] = dict(sha256=sha(lock), entries=len(crates),
        packages={x["name"] + "@" + x["version"]:x.get("checksum","source tree") for x in crates})
print(json.dumps(data, indent=2, sort_keys=True))
