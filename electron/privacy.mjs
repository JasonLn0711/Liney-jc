import { execFile, spawn } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";

const run = promisify(execFile);
const names = { stable: "liney-jc", preview: "liney-jc-preview", dev: "liney-jc-dev" };

export function temporaryProfile(runtime, parent = process.env.XDG_RUNTIME_DIR || tmpdir()) {
  const root = mkdtempSync(join(parent, "liney-jc-temporary-"));
  return { ...runtime, temporary: true, stateDir: join(root, "data"), configDir: join(root, "config"),
    cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

// Chromium can flush preferences after Electron's quit event. Pin a private,
// random directory as cwd and check its identity again after the parent exits.
// All parameters are positional. No renderer-controlled path is accepted.
export function watchTemporaryProfile(runtime) {
  const root = dirname(runtime.stateDir);
  if (!runtime.temporary || !/^liney-jc-temporary-[A-Za-z0-9]{6}$/.test(basename(root)) ||
      !lstatSync(root).isDirectory()) throw new Error("Invalid temporary root");
  const child = spawn("/bin/sh", ["-c", `
    /usr/bin/tail --pid="$1" -s 0.1 -f /dev/null || exit 1
    [ ! -L "$2" ] && [ "$2" -ef . ] || exit 1
    /usr/bin/rm -rf -- "$2"
  `, "jc-temporary-cleanup", String(process.pid), root], {
    cwd:root, env:{PATH:"/usr/bin:/bin"}, stdio:"ignore", detached:true,
  });
  child.unref();
}

// After a verified reset, Chromium can recreate network metadata during
// shutdown. Clean only known late writes in the newly empty directory.
// Never recursively delete a profile by name from the background process.
export function cleanResetRemainder(runtime) {
  const root = runtime.stateDir;
  if (basename(root) !== names[runtime.channel]) throw new Error("Invalid JC directory");
  mkdirSync(root, {mode:0o700});
  const child = spawn("/bin/sh", ["-c", `
    /usr/bin/tail --pid="$1" -s 0.1 -f /dev/null || exit 1
    [ ! -L "$2" ] && [ "$2" -ef . ] || exit 1
    [ ! -L SingletonLock ] && [ ! -e liney.sqlite ] || exit 0
    /usr/bin/rm -rf -- Cache "Network Persistent State" "Local State" "Session Storage" Preferences
    /usr/bin/rmdir -- "$2"
  `, "jc-reset-cleanup", String(process.pid), root], {
    cwd:root, env:{PATH:"/usr/bin:/bin"}, stdio:"ignore", detached:true,
  });
  child.unref();
}

// Capture the original directories. A renderer can never provide a path.
export function profileEraser({ channel, stateDir, configDir }) {
  const dirs = [...new Set([stateDir, configDir])];
  const original = dirs.map(dir => lstatSync(dir));
  return () => {
    for (const [index, dir] of dirs.entries()) {
      const now = lstatSync(dir);
      if (!names[channel] || basename(dir) !== names[channel] || !now.isDirectory() ||
        original[index].ino !== now.ino || original[index].dev !== now.dev) {
        throw new Error("JC profile changed. Reset cancelled.");
      }
    }
    const autostart = join(dirname(configDir), "autostart");
    if (lstatSync(autostart, {throwIfNoEntry:false})?.isDirectory()) {
      rmSync(join(autostart, names[channel] + ".desktop"), {force:true});
      const login = join(autostart,"io.github.jasonln0711.LineyJC.Preview.desktop");
      if (channel==="preview" && lstatSync(login,{throwIfNoEntry:false})?.isSymbolicLink()) rmSync(login);
    }
    for (const dir of dirs) rmSync(dir, {recursive:true, force:true});
  };
}

const services = [
  ["org.gnome.ScreenSaver", "/org/gnome/ScreenSaver"],
  ["org.freedesktop.ScreenSaver", "/org/freedesktop/ScreenSaver"],
];
async function screenService(method, execute = run) {
  for (const [name, path] of services) {
    try {
      const {stdout} = await execute("/usr/bin/gdbus", ["call", "--session", "--dest", name,
        "--object-path", path, "--method", name + "." + method], {timeout:1200});
      if (method === "Lock") return true;
      if (stdout.trim() === "(true,)") return true;
      if (stdout.trim() === "(false,)") return false;
    } catch { /* Try the next desktop interface. */ }
  }
  return null;
}

export async function safeToPreview(privacy, idleState, execute) {
  if (privacy || idleState === "locked") return false;
  return (await screenService("GetActive", execute)) === false;
}

export function desktopPrivacy(configDir, powerMonitor, warn, execute) {
  const flag = join(configDir, "privacy-mode");
  let enabled = existsSync(flag);
  let locking = false;
  let attempted = false;
  function status() { return { enabled }; }
  async function set(value) {
    if (value) {
      if (await screenService("GetActive", execute) === null) throw new Error("Desktop lock unavailable");
      mkdirSync(configDir, {recursive:true, mode:0o700});
      writeFileSync(flag, "1", {flag:"wx",mode:0o600});
    } else rmSync(flag, {force:true});
    enabled = value;
    attempted = false;
    return status();
  }
  async function check() {
    if (!enabled || locking) return;
    if (powerMonitor.getSystemIdleTime() < 300) { attempted = false; return; }
    if (attempted) return;
    locking = attempted = true;
    try {
      if (await screenService("GetActive", execute) === true || !enabled) return;
      if (!await screenService("Lock", execute)) { warn(); return; }
      await new Promise(resolve => setTimeout(resolve, 1500));
      if (enabled && await screenService("GetActive", execute) !== true) warn();
    } finally { locking = false; }
  }
  return {status, set, check};
}
