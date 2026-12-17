import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

const read = file => JSON.parse(readFileSync(file, "utf8"));
const automation = read("automation/package.json");
const ledger = "electron/jc-releases.json";
const releases = read(ledger);
const pkg = read("package.json");
const lock = read("package-lock.json");
const current = releases.at(-1);
assert.equal(automation.jc,current.version);
assert.equal(automation.build,current.build);
const levels = ["major", "minor", "patch"];

function next(version, level) {
  const index = levels.indexOf(level);
  assert(index >= 0, "Expected major, minor or patch");
  return version.split(".").map((part, i) => i < index ? part : i === index ? Number(part) + 1 : 0).join(".");
}

assert.equal(releases[0].version, "1.0.0");
for (const [i, entry] of releases.entries()) {
  assert.match(entry.build, /^\d+\.\d+\.\d+-jc\.\d+$/);
  assert.equal(Number(entry.build.split("-jc.")[1]), i + 1);
  assert(entry.date && entry.change.trim());
  if (i) assert(levels.some(level => next(releases[i-1].version, level) === entry.version), "Invalid JC version step");
}
for (const item of [pkg, lock, lock.packages[""]]) assert.equal(item.version, current.build);

const [, , level, ...words] = process.argv;
if (level) {
  const change = words.join(" ").trim();
  assert(change, 'Usage: npm run jc:version -- minor "Release summary"');
  const version = next(current.version, level);
  const build = current.build.replace(/\d+$/, String(releases.length + 1));
  const date = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Taipei"}).format(new Date());
  automation.jc = version;
  automation.build = build;
  writeFileSync("automation/package.json",JSON.stringify(automation,null,2)+"\n");
  releases.push({version, build, date, change});
  pkg.version = lock.version = lock.packages[""].version = build;
  for (const [file, data] of [["package.json", pkg], ["package-lock.json", lock]]) {
    writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  }
  writeFileSync(ledger, "[\n" + releases.map(entry => "  " + JSON.stringify(entry)).join(",\n") + "\n]\n");
}
for (const {date, version, build, change} of releases) console.log(date, "v" + version, build, change);
