import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
const sha = data => createHash("sha256").update(data).digest("hex");
const read = file => JSON.parse(readFileSync(file, "utf8"));
const pins = read("scripts/jc-helper-pins.json");
const native = "electron/native";
const manifest = join(native, "jc-integrity.json");
const current = {};
for (const name of [...Object.keys(pins), "jc-wallet", "jc-sqlite.node"]) {
  const path = join(native, name);
  const info = lstatSync(path);
  assert(info.isFile() && !(info.mode & 0o022), "Unsafe native file " + name);
  current[name] = sha(readFileSync(path));
  if (pins[name]) assert.equal(current[name], pins[name], name);
}
function collect(dir, prefix = "") {
  return readdirSync(dir).sort().flatMap(name => {
    if (name === "node_modules") return [];
    const path = join(dir, name);
    const relative = prefix + name;
    const info = lstatSync(path);
    if (info.isDirectory()) return collect(path, relative + "/");
    assert(info.isFile());
    return [relative + "\0" + sha(readFileSync(path))];
  });
}
const tree = {};
for (const name of ["@evex/linejs", "@evex-dev/linejs-types"]) {
  const dir = "node_modules/" + name;
  const files = collect(dir);
  const version = read(dir + "/package.json").version;
  tree[name] = {version, files: files.length, sha256: sha(files.join("\n"))};
}
if (process.argv.includes("--inspect")) console.log(JSON.stringify(tree, null, 2));
else {
  assert.deepEqual(tree, read("scripts/jc-linejs-pins.json"), "LINEJS source drift. Review before changing pins.");
  if (process.argv.includes("--seal")) writeFileSync(manifest, JSON.stringify(current, null, 2) + "\n");
  else assert.deepEqual(read(manifest), current);
  console.log("JC native files and LINEJS source hashes verified");
}
