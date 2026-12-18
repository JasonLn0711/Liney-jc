"""Supervise a user-approved, schema-compatible Preview restart."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time


def switch(base, target):
    with tempfile.TemporaryDirectory(dir=base) as folder:
        link = Path(folder) / "current"
        link.symlink_to(target)
        link.replace(base / "liney-jc-current")
        sync_dir(base)


def sync_dir(folder):
    fd = os.open(folder, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def snapshot(profile, backup):
    files = [profile / "liney.sqlite"]
    for suffix in ("-wal", "-journal"):
        extra = profile / ("liney.sqlite" + suffix)
        if extra.exists():
            files.append(extra)
    if any(f.is_symlink() or not f.is_file() or f.stat().st_uid != os.getuid() for f in files):
        raise ValueError("profile")
    if not files[0].stat().st_size or shutil.disk_usage(backup).free < sum(f.stat().st_size for f in files) + 67108864:
        raise ValueError("space")
    for source in files:
        with source.open("rb") as src, (backup / source.name).open("x+b") as dest:
            shutil.copyfileobj(src, dest)
            dest.flush()
            os.fsync(dest.fileno())
            src.seek(0)
            dest.seek(0)
            if hashlib.file_digest(src, "sha256").digest() != hashlib.file_digest(dest, "sha256").digest():
                raise ValueError("copy")
    sync_dir(backup)


def retain_two(profile, config, newest):
    # Only prune installer snapshots and the original manual Preview backup layout.
    candidates = []
    allowed = {"liney.sqlite", "liney.sqlite-wal", "liney.sqlite-journal", "liney.sqlite-shm"}
    for parent, pattern in (
        (config, r"before-1\.3\.25-jc\.\d+-[a-z0-9_]{8}"),
        (profile.parent, r"liney-jc-backup-v\d+\.\d+\.\d+-[a-zA-Z0-9]{6}"),
    ):
        for folder in parent.iterdir():
            if not re.fullmatch(pattern, folder.name) or folder == newest or folder.is_symlink() or not folder.is_dir():
                continue
            info = folder.stat()
            if info.st_uid != os.getuid() or info.st_mode & 0o077 or folder.is_mount():
                continue
            files = list(folder.iterdir())
            if not any(f.name == "liney.sqlite" for f in files) or any(
                f.name not in allowed or f.is_symlink() or not f.is_file() or f.stat().st_uid != os.getuid()
                for f in files
            ):
                continue
            candidates.append((info.st_mtime_ns, folder, files))
    for _, folder, files in sorted(candidates, reverse=True)[1:]:
        for file in files:
            file.unlink()
        folder.rmdir()
        sync_dir(folder.parent)


def main():
    os.umask(0o077)
    parent, old, new, profile, config, expires, unit = sys.argv[1:]
    profile, config = Path(profile), Path(config)
    base = Path.home() / ".local/opt"
    if not all(re.fullmatch(r"1\.3\.25-jc\.\d+", v) for v in (old, new)) or int(new.split(".")[-1]) <= int(old.split(".")[-1]):
        raise ValueError("version")
    previous, target = [base / ("liney-jc-preview-" + v) for v in (old, new)]
    current = base / "liney-jc-current"
    binary = "liney-jc-preview"
    journal = config / "switch.json"
    ready = config / "healthy"
    lock = os.open(base, os.O_DIRECTORY)
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    if any(folder.is_symlink() or not os.access(folder / binary, os.X_OK) for folder in (previous, target)):
        raise ValueError("installation")
    def record(status):
        temp = journal.with_suffix(".tmp")
        with temp.open("w") as out:
            json.dump(dict(unit=unit, status=status, old=old, new=new, time=int(time.time())), out)
            out.flush()
            os.fsync(out.fileno())
        temp.replace(journal)
        sync_dir(config)
    if parent == "--recover":
        prior = json.loads(journal.read_text())
        if prior["status"] != "testing" or prior["new"] != new or prior["old"] != old or current.readlink() not in (previous, target):
            raise ValueError("receipt")
        switch(base, previous)
        record("rolled-back")
        return
    if current.readlink() != previous:
        raise ValueError("changed")
    ready.unlink(missing_ok=True)
    record("waiting")
    for _ in range(300):
        if not Path("/proc", str(int(parent))).exists():
            break
        time.sleep(.1)
    else:
        record("aborted")
        return
    child = None
    try:
        if (profile / "SingletonLock").is_symlink():
            raise ValueError("busy")
        with tempfile.TemporaryDirectory(prefix=".snapshot-", dir=config) as staging:
            snapshot(profile, Path(staging))
            backup = config / ("before-" + new + "-" + Path(staging).name.removeprefix(".snapshot-"))
            Path(staging).rename(backup)
            sync_dir(config)
        retain_two(profile, config, backup)
        if (profile / "SingletonLock").is_symlink():
            raise ValueError("busy")
        if time.time()*1000 >= int(expires):
            raise ValueError("expired")
        record("testing")
        switch(base, target)
        child = subprocess.Popen([target / binary, "--jc-update-trial"])
        for _ in range(600):
            if child.poll() is not None:
                break
            if ready.is_file() and ready.read_text() == str(child.pid):
                record("installed")
                os.close(lock)
                child.wait()
                return
            time.sleep(.1)
        if child.poll() is None:
            # A slow or locked profile may still be in use. Never kill a live writer.
            record("unconfirmed")
            os.close(lock)
            child.wait()
            return
    except Exception:
        if child is not None and child.poll() is None:
            raise
    switch(base, previous)
    record("rolled-back")
    os.close(lock)
    subprocess.run([previous / binary], check=False)


if __name__ == "__main__":
    main()
