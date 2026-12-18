"""Exercise the real supervisor with disposable executables, never the desktop."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

for scenario in ("healthy", "crash", "expired", "missing"):
    with tempfile.TemporaryDirectory() as home:
        root = Path(home)
        profile = root / "data"
        config = root / "config"
        base = root / ".local/opt"
        old, new = "1.3.25-jc.16", "1.3.25-jc.17"
        previous, target = [base / ("liney-jc-preview-" + v) for v in (old, new)]
        for folder in (previous, target, profile, config):
            folder.mkdir(mode=0o700, parents=True)
        current = base / "liney-jc-current"
        current.symlink_to(previous)
        database = profile / "liney.sqlite"
        if scenario != "missing":
            database.write_bytes(b"original")
            (profile / "liney.sqlite-wal").write_bytes(b"wal")
            inode = database.stat().st_ino
        for folder, command in (
            (previous, 'touch "$HOME/returned"'),
            (target, 'printf %s "$$" > "$HOME/config/healthy"; sleep 0.5' if scenario == "healthy" else "exit 1"),
        ):
            binary = folder / "liney-jc-preview"
            binary.write_text("#!/bin/sh\n" + command + "\n")
            binary.chmod(0o700)
        legacy = root / "liney-jc-backup-v1.9.0-AbC012"
        recent = config / "before-1.3.25-jc.16-abcdefgh"
        for index, folder in enumerate([legacy, recent], start=1):
            folder.mkdir(mode=0o700)
            (folder / "liney.sqlite").write_bytes(b"old")
            os.utime(folder, (index, index))
        unrelated = config / "before-1.3.25-jc.16-ijklmnop"
        unrelated.mkdir(mode=0o700)
        (unrelated / "personal").write_bytes(b"keep")
        (unrelated / "liney.sqlite").symlink_to(database)
        subprocess.run([sys.executable, "-I", Path(__file__).with_name("jc-switch.py"),
                        "99999999", old, new, profile, config,
                        "0" if scenario == "expired" else str(int(time.time()*1000)+10000), "fixture"],
                       env=dict(os.environ, HOME=home), check=True, timeout=10)
        healthy = scenario == "healthy"
        assert current.readlink() == (target if healthy else previous)
        assert (root / "returned").exists() != healthy
        assert json.loads((config / "switch.json").read_text())["status"] == ("installed" if healthy else "rolled-back")
        if scenario != "missing":
            assert database.stat().st_ino == inode
            assert recent.exists() and not legacy.exists()
            backup, = config.glob("before-1.3.25-jc.17-*")
            assert (backup / "liney.sqlite").read_bytes() == b"original"
            assert (backup / "liney.sqlite-wal").read_bytes() == b"wal"
            assert not backup.stat().st_mode & 0o077
        else:
            assert not database.exists() and recent.exists() and legacy.exists()
        assert (unrelated / "personal").read_bytes() == b"keep"
        if healthy:
            journal = config / "switch.json"
            journal.write_text(json.dumps(dict(status="testing", old=old, new=new)))
            subprocess.run([sys.executable, "-I", Path(__file__).with_name("jc-switch.py"),
                            "--recover", old, new, profile, config, "0", "recovery"],
                           env=dict(os.environ, HOME=home), check=True, timeout=10)
            assert current.readlink() == previous and database.stat().st_ino == inode
            print("interrupted switch recovery passed")
        print(scenario, "passed")
