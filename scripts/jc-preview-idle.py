"""Measure an unmodified JC Preview package at the login screen on Linux."""
import argparse
import json
import os
from pathlib import Path
import signal
import statistics
import subprocess
import sys
import tempfile
import time


def sample(root):
    """Follow descendants of our isolated desktop, including new helpers."""
    processes = {}
    for stat in Path("/proc").glob("[0-9]*/stat"):
        try:
            fields = stat.read_text().rsplit(")", 1)[1].split()
            processes[int(stat.parent.name)] = (
                int(fields[1]), int(fields[11]) + int(fields[12]), int(fields[21]), fields[19]
            )
        except (OSError, ValueError, IndexError):
            continue
    ids = {root}
    while True:
        children = {pid for pid, row in processes.items() if row[0] in ids}
        if children <= ids:
            break
        ids.update(children)
    rows = {}
    for pid in ids:
        if pid not in processes:
            continue
        try:
            name = Path("/proc", str(pid), "comm").read_text().strip()
        except OSError:
            continue
        if name == "jc-image":
            raise RuntimeError("Unexpected image processor in the idle desktop")
        _, ticks, pages, started = processes[pid]
        rows[pid, started] = (ticks, pages)
    if len(rows) < 3 or root not in processes:
        raise RuntimeError("Desktop process tree unavailable")
    return rows


def measure(proc, root, count, quiet):
    time.sleep(8)
    profile = root / "liney-jc-preview"
    last = sample(proc.pid)
    start = time.monotonic()
    rss, ticks = [], 0
    for i in range(1, count + 1):
        time.sleep(max(0, start + 5 * i - time.monotonic()))
        if proc.poll() is not None or not (profile / "agent.sock").is_socket():
            raise RuntimeError("Preview stopped or local API unavailable")
        if os.path.lexists(profile / "agent-session.sock"):
            raise RuntimeError("Unexpected temporary session endpoint")
        rows = sample(proc.pid)
        ticks += sum(max(0, row[0] - last.get(key, (0, 0))[0]) for key, row in rows.items())
        rss.append(sum(row[1] for row in rows.values()) * os.sysconf("SC_PAGE_SIZE") / 1048576)
        last = rows
        if not quiet and (i % 12 == 0 or i == count):
            print(f"Idle login screen · {i}/{count} samples", file=sys.stderr, flush=True)
    elapsed = time.monotonic() - start
    return {
        "samples": len(rss), "seconds": round(elapsed, 2), "lastProcesses": len(last),
        "meanRssMiB": round(statistics.mean(rss), 2), "maxRssMiB": round(max(rss), 2),
        "cpuPercent": round(100 * ticks / os.sysconf("SC_CLK_TCK") / elapsed, 3),
    }


def main():
    parser = argparse.ArgumentParser(
        description=__doc__,
        epilog="Run with xvfb-run -a python3 scripts/jc-preview-idle.py /path/to/liney-jc-preview",
    )
    parser.add_argument("binary", type=Path)
    parser.add_argument("--samples", type=int, default=120, help="5-second samples (default: 120)")
    parser.add_argument("--no-progress", action="store_true", help="Print only the final JSON on success")
    args = parser.parse_args()
    if args.samples < 1 or not os.environ.get("DISPLAY") or not os.environ.get("XAUTHORITY"):
        parser.error("Use xvfb-run -a and a positive sample count")
    if not args.binary.is_file() or not os.access(args.binary, os.X_OK):
        parser.error("Supply an executable Preview binary")
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="jc-idle-") as tmp:
        env = dict(HOME=tmp, XDG_RUNTIME_DIR=tmp, LINEY_JC_TEST_ROOT=tmp,
                   DBUS_SESSION_BUS_ADDRESS=f"unix:path={tmp}/absent", LINEY_DISABLE_AUTO_RESTORE="1",
                   **{k: os.environ[k] for k in ("PATH", "DISPLAY", "XAUTHORITY")})
        proc = subprocess.Popen([args.binary.resolve()], env=env, cwd=tmp, start_new_session=True,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            result = measure(proc, Path(tmp), args.samples, args.no_progress)
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=7)
                except subprocess.TimeoutExpired:
                    os.killpg(proc.pid, signal.SIGKILL)
                    proc.wait()
        print(json.dumps(result))


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError) as error:
        sys.exit(f"Idle check failed · {error}")
    except KeyboardInterrupt:
        sys.exit(130)
