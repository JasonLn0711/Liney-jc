"""Black-box checks using stock SQLite and the compiled engine on a private test bus."""
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile

app = Path(__file__).resolve().parents[1]
if not __debug__:
    sys.exit("Assertions must be enabled")
if len(sys.argv) == 1:
    with tempfile.TemporaryDirectory(prefix="jc-check-") as root:
        env = dict(PATH=os.environ["PATH"], HOME=root, XDG_RUNTIME_DIR=root,
                   LINEY_JC_TEST_ROOT=root, LINEY_DISABLE_AUTO_RESTORE="1", LINEY_ENABLE_CALLS="0",
                   LINEY_JC_WALLET_BINARY=str(app / "electron/native/jc-wallet"))
        for key in ("CONFIG", "CACHE", "DATA", "STATE"):
            env["XDG_" + key + "_HOME"] = root + "/" + key
        command = """printf %s synthetic | gnome-keyring-daemon --unlock --components=secrets >/dev/null
gnome-keyring-daemon --start --components=secrets >/dev/null
exec "$@"
"""
        subprocess.run(["dbus-run-session", "--", "sh", "-ec", command, "private",
                        sys.executable, __file__, root], env=env, check=True, timeout=35)
    sys.exit(0)

root = Path(sys.argv[1])
assert root == Path(os.environ["HOME"]) == Path(os.environ["XDG_RUNTIME_DIR"])
assert root.name.startswith("jc-check-") and os.environ["LINEY_DISABLE_AUTO_RESTORE"] == "1"
profile = root / "liney-jc-engine"
profile.mkdir(mode=0o700)
path = profile / "liney.sqlite"
message = "JC-SYNTHETIC-chat-721693"
payload = b"JC-SYNTHETIC-media-193447"
auth = "JC-SYNTHETIC-token-225363"
with sqlite3.connect(path) as db:
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("CREATE TABLE messages(account_id, chat_id, kind, id, text, created_time, updated_at)")
    db.execute("INSERT INTO messages VALUES('default','u-test','dm','m1',?,1730000000000,1730000000000)", (message,))
db.close()
(profile / "auth.json").write_text(json.dumps({"accessToken": auth}))
for folder in ("media", "video-cache", "file-cache", "media-upload-tmp", "notification-avatars"):
    (profile / folder).mkdir(mode=0o700)
    (profile / folder / "fixture").write_bytes(payload * 12000)
request = json.dumps(dict(id="read", version=1, method="message.list",
                          params=dict(chatId="u-test", kind="talk", limit=1))) + "\n"
for trial in ("upgrade", "restart"):
    trace = root / (trial + ".trace")
    cmd = ["strace", "-qq", "-f", "-e", "trace=connect,bind,listen,sendto", "-s", "0",
           "-o", str(trace), "node", str(app / "electron/dist/engine.mjs")]
    result = subprocess.run(cmd, input=request, text=True, capture_output=True, timeout=12, check=True)
    responses = [json.loads(line) for line in result.stdout.splitlines() if line.startswith("{")]
    assert any(x.get("id") == "read" and x.get("ok") and x.get("result") and
               x["result"][0].get("text") == message for x in responses), "Cached conversation unavailable"
    assert auth not in result.stdout + result.stderr
    assert message not in result.stderr
    assert not re.search(r"AF_INET6?\b|listen\(", trace.read_text()), "Unexpected network activity"
    assert not (profile / "auth.json").exists()
    assert (profile / "protected-v3.json").is_file()
    assert (profile / "session-v2.enc").is_file()
    assert not path.read_bytes().startswith(b"SQLite format 3")
    for file in profile.rglob("*"):
        assert not file.is_symlink() and not (file.stat().st_mode & 0o077), file.name
        if file.is_file():
            data = file.read_bytes()
            assert all(v not in data for v in (message.encode(), payload, auth.encode())), file.name
    try:
        check = sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True)
        check.execute("SELECT * FROM sqlite_schema").fetchall()
        raise AssertionError("Stock SQLite unexpectedly opened protected database")
    except sqlite3.DatabaseError as error:
        assert error.sqlite_errorcode == sqlite3.SQLITE_NOTADB
    finally:
        check.close()
    print("JC", trial, "offline read, permissions, marker scan, stock SQLite denial, zero IP socket calls passed")
