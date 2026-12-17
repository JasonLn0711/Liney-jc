"""Exercise the session CLI on an isolated Linux PTY and a synthetic Unix peer.

Run python3 scripts/jc-session-cli-check.py [PATH/TO/liney].
"""
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pty
import re
import select
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import termios
import time
import zlib

cli = Path(sys.argv[1] if len(sys.argv) > 1 else "automation/liney").resolve()
watch = ["events", "watch", "--jsonl"]
receive = ["attachments", "receive", "--stdout"]


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(b"\x00\xff\xff\xff")) + chunk(b"IEND", b""))


def check(mode, args, expected, flags=("--error-json",)):
    with tempfile.TemporaryDirectory(prefix="jc-pty-") as root:
        env = dict(PATH=os.environ["PATH"], HOME=root, LINEY_DIR=root, LINEY_TOKEN="PRIVATE_TEST", NO_COLOR="1")
        path = root + "/agent-session.sock"
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 30, 0, 0))

        def control():
            os.setsid()
            if mode != "no-terminal":
                fcntl.ioctl(slave, termios.TIOCSCTTY, 0)

        with socket.socket(socket.AF_UNIX) as server, open(root + "/out", "wb") as file:
            if mode != "missing":
                server.bind(path)
                os.chmod(path, 0o666 if mode == "unsafe" else 0o600)
                server.listen()
            server.settimeout(.05)
            stdout = file if mode == "file" else slave if mode == "tty" else subprocess.PIPE
            with subprocess.Popen([cli, *args, *flags], env=env, stdin=subprocess.DEVNULL,
                                  stdout=stdout, stderr=slave if mode == "narrow" else subprocess.PIPE,
                                  preexec_fn=control, pass_fds=(slave,)) as proc:
                proof = None
                methods = []
                count = 0
                start = time.monotonic()
                while proc.poll() is None and mode != "missing":
                    if time.monotonic() - start > 6:
                        proc.kill()
                        raise TimeoutError(mode)
                    try:
                        conn, _ = server.accept()
                    except socket.timeout:
                        continue
                    with conn:
                        conn.settimeout(2)
                        raw = conn.makefile("rb").read(2049)
                        assert raw.endswith(b"\n") and b"PRIVATE" not in raw
                        req = json.loads(raw)
                        assert set(req) == {"method", "params", "sessionVersion", "proof"}
                        proof = proof or req["proof"]
                        assert re.fullmatch("[0-9a-f]{64}", proof) and req["proof"] == proof
                        method = req["method"]
                        methods.append(method)
                        reply = dict(ok=True, sessionVersion=1)
                        if method == "session.open":
                            assert req["params"]["purpose"] == ("image" if args == receive else "watch")
                            reply.update(result=dict(code="003217", remainingMs=60000))
                        elif method == "session.await":
                            if mode == "narrow":
                                time.sleep(.6)
                            remaining = 120 if mode.startswith("expiry-") else 27000
                            reply.update(result=dict(state="active", remainingMs=remaining))
                        elif method == "events.next":
                            if mode == "interrupt":
                                proc.send_signal(signal.SIGINT)
                                continue
                            count += 1
                            if mode == "retry" and count == 1:
                                assert req["params"]["after"] == 0
                                continue
                            if mode.startswith("expiry-"):
                                time.sleep(.18)
                                if mode == "expiry-lost":
                                    continue
                                if mode == "expiry-end":
                                    reply.update(ok=False, code="ENDED")
                                else:
                                    reply.update(result=dict(next=1, events=[dict(seq=1, type="message.arrived")]))
                            elif mode == "gap":
                                reply.update(ok=False, code="GAP")
                            elif req["params"]["after"] == 0:
                                reply.update(result=dict(next=1, events=[dict(seq=1, type="message.arrived")]))
                            else:
                                assert req["params"]["after"] == 1
                                reply.update(ok=False, code="ENDED")
                        elif method == "attachments.receive":
                            if mode == "short":
                                conn.sendall(b'{"sessionVersion":1,"ok":')
                                continue
                            if mode == "epipe":
                                proc.stdout.close()
                            if mode == "image-interrupt":
                                proc.send_signal(signal.SIGINT)
                                continue
                            reply.update(result=dict(width=1, height=1, mime="image/png", size=len(png),
                                                     data=base64.b64encode(png).decode("ascii"),
                                                     sha256="0"*64 if mode == "digest" else hashlib.sha256(png).hexdigest()))
                        else:
                            assert method == "session.stop"
                            reply.update(result=dict(stopped=True))
                        try:
                            conn.sendall(json.dumps(reply).encode() + b"\n")
                        except BrokenPipeError:
                            if not mode.startswith("expiry-"):
                                raise
                if mode == "epipe":
                    proc.stdout = None
                out, err = proc.communicate(timeout=3)
                out, err = out or b"", err or b""
                tty = os.read(master, 8192) if select.select([master], [], [], .1)[0] else b""
                os.close(master)
                os.close(slave)
                assert proc.returncode == expected, (mode, proc.returncode, expected)
                assert out == (b"" if expected or mode == "expiry-end" else png if args == receive else b'{"seq":1,"type":"message.arrived"}\n'), mode
                assert b"003217" not in err + out and (b"003217" in tty) == bool(methods), mode
                for marker in (root, "PRIVATE_TEST", proof):
                    assert not marker or marker.encode() not in err + out + tty
                if expected:
                    data = json.loads(err)
                    assert set(data) == {"code", "stage", "partial", "retryable", "requestId"}
                    assert data["partial"] == (expected == 5 or mode == "image-interrupt")
                    assert methods.count("attachments.receive") <= 1
                    if expected == 130:
                        assert "session.stop" in methods
                else:
                    assert not err and b"\x1b" not in tty
                if mode.startswith("expiry-"):
                    assert count == 1
                    if expected:
                        assert data["code"] == "GAP"
                if mode == "retry":
                    assert count == 3


for mode in ("no-terminal", "unsafe", "file", "tty"):
    check(mode, receive, 3)
check("missing", watch, 4)
check("args", watch + ["--stdout"], 2)
print("Session CLI · invalid setup and unsafe output rejected", flush=True)
for mode, status in (("short", 5), ("digest", 5), ("epipe", 5), ("image-interrupt", 130), ("png", 0)):
    check(mode, receive, status)
print("Session CLI · binary output, digest, truncation, EPIPE and interruption passed", flush=True)
check("retry", watch, 0, ("--no-progress",))
check("interrupt", watch, 130)
check("gap", watch, 6)
check("expiry-end", watch, 0)
check("expiry-data", watch, 6)
check("expiry-lost", watch, 6)
check("narrow", watch, 0, ())
print("Session CLI · JSONL, retry, cancellation, gaps and 30-column terminal passed")
