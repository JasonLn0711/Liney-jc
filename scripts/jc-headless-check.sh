#!/bin/sh
# A private bus and synthetic credentials keep both runs away from live profiles.
set -eu
cd "$(dirname "$0")/.."
base=$(mktemp -d)
trap 'rm -rf "$base"' EXIT
export HOME="$base" XDG_RUNTIME_DIR="$base" LINEY_JC_TEST_ROOT="$base/profiles" LINEY_DISABLE_AUTO_RESTORE=1
export XDG_CONFIG_HOME="$base/config" XDG_DATA_HOME="$base/data" XDG_CACHE_HOME="$base/cache"
unset DISPLAY WAYLAND_DISPLAY GNOME_KEYRING_CONTROL
export LINEY_DIR="$base/profiles/liney-jc-dev"
if [ "$#" -gt 0 ]; then
  export JC_EXECUTABLE="$(realpath "$1")" LINEY_DIR="$base/profiles/liney-jc-preview"
fi
mkdir -m700 -p "$LINEY_DIR"
cat > "$base/check" <<'CHECK'
set -eu
if [ "$1" = wallet ]; then
  printf %s synthetic | gnome-keyring-daemon --unlock --components=secrets >/dev/null
  gnome-keyring-daemon --start --components=secrets >/dev/null
  electron/native/jc-wallet --liney-keyring-probe
fi
start() {
  mode=$1
  if [ -n "${JC_EXECUTABLE:-}" ]; then
    set -- "$JC_EXECUTABLE"
  else
    set -- node_modules/electron/dist/electron .
  fi
  "$@" --jc-headless --ozone-platform=headless --disable-gpu >"$HOME/service.log" 2>&1 &
  host=$!
  trap 'kill "$host" 2>/dev/null || true' EXIT
  for i in $(seq 1 160); do
    grep -q "Liney headless ready $mode" "$HOME/service.log" && break
    if ! kill -0 "$host" || [ "$i" = 160 ]; then cat "$HOME/service.log"; exit 1; fi
    sleep .1
  done
  test -S "$LINEY_DIR/agent.sock"
}
stop() {
  kill -TERM "$host"
  wait "$host"
  trap - EXIT
}
cli=automation/liney.mjs
if [ -n "${JC_EXECUTABLE:-}" ]; then cli="$(dirname "$JC_EXECUTABLE")/resources/automation/liney.mjs"; fi
start "$1"
if [ "$1" = locked ]; then
  test ! -e "$LINEY_DIR/liney.sqlite"
  if node "$cli" chats list 2>/dev/null; then exit 1; fi
else
  node "$cli" chats list --unread | grep -q '"unread":2'
  if [ "${JC_CODEX_CHECK:-}" = 1 ]; then
    XDG_DATA_HOME="$LINEY_JC_TEST_ROOT" /usr/bin/python3 - "$(dirname "$cli")/liney-codex" <<'PYTEST'
import json, os, pexpect, subprocess, sys
cli = sys.argv[1]
key = os.environ.pop("LINEY_TOKEN")
with pexpect.spawn(cli, ["pair"], encoding="utf-8", timeout=25) as prompt:
    prompt.expect_exact("Paste the Codex LINEY_TOKEN (hidden): ")
    assert not prompt.getecho()
    prompt.sendline(key)
    prompt.expect(pexpect.EOF)
    assert key not in prompt.before and "Keyring verified" in prompt.before
def run(*args):
    value = subprocess.check_output([cli, *args], text=True)
    assert key not in value
    return json.loads(value)
assert run("status")["authorizedRooms"] == 1
assert run("messages","history","--chat","room")[0]["id"] == "123"
assert run("messages","history","--chat","room","--before","123") == []
subprocess.run([cli, "forget"], check=True)
assert subprocess.run([cli,"status"], capture_output=True).returncode != 0
print("Codex keyring, history and forget passed")
PYTEST
  fi
  echo "reply" | node "$cli" drafts create --chat room --reply-to 123 --stdin | grep -q '"revision":1'
  if [ -n "${JC_PEER_CLI:-}" ]; then
    node "$JC_PEER_CLI" messages list --chat room | grep -q '"id":"123"'
    node "$JC_PEER_CLI" drafts list --chat room | grep -q '"revision":1'
    echo "second" | node "$JC_PEER_CLI" drafts create --chat room --stdin | grep -q '"revision":1'
    node "$cli" drafts list --chat room | grep -q '"text":"second"'
    echo "Cross-version read and write passed"
  fi
  stop
  start wallet
  node "$cli" drafts list --chat room | grep -q '"text":"reply"'
  node "$cli" chats list --unread | grep -q '"unread":2'
fi
stop
echo "Headless $1 passed"
CHECK
LINEY_TOKEN="$(printf "%064d" 0)" DBUS_SESSION_BUS_ADDRESS="unix:path=$base/absent" sh "$base/check" locked
printf '%s' '{"accessToken":"offline-fixture"}' > "$LINEY_DIR/auth.json"
LINEY_TOKEN=$(node_modules/.bin/bun -e '
  import {LineyDatabase} from "./engine/database.ts";
  const db=new LineyDatabase(process.env.LINEY_DIR+"/liney.sqlite");
  db.upsertChat("default",{id:"room",name:"Test",kind:"dm",unread:2,lastMessageTime:10});
  db.upsertMessage("default",{id:"123",chatId:"room",kind:"dm",text:"sample",createdTime:10,isMine:false});
  if(process.env.JC_CODEX_CHECK==="1"){
    const {profile}=db.clients("default","clients.list");
    console.log(db.clients("default","clients.create",{profile,name:"Codex",scope:"draft",
      dm:true,group:false,include:[],exclude:[]}).token);
  }else console.log(db.review("default","room","access.set",{scope:"draft"}).token);
  db.close();')
export LINEY_TOKEN
# Omit desktop portal services on this display-less test bus.
sed "/standard_session_servicedirs/d" /usr/share/dbus-1/session.conf > "$base/bus.conf"
dbus-run-session --config-file="$base/bus.conf" -- sh "$base/check" wallet
