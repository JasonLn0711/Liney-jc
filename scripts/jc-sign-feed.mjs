// Run offline after reviewing the exact package and confirming profile compatibility.
import {readFileSync, createReadStream, statSync} from "node:fs";
import {createHash, createPrivateKey, sign} from "node:crypto";
import {basename} from "node:path";
import {arch, filename, verifiedRelease} from "../electron/preview-update.mjs";
const [file,notes,approval]=process.argv.slice(2);
const {version,build}=JSON.parse(readFileSync("automation/package.json"));
if (!notes || basename(file)!==filename(build) || approval!=="--compatible-v1") throw Error("Expected reviewed native DEB, notes and --compatible-v1");
const hash=createHash("sha256");
for await (const chunk of createReadStream(file)) hash.update(chunk);
const payload=JSON.stringify({product:"liney-jc",channel:"preview",arch,version,build,
  linejs:JSON.parse(readFileSync("package.json")).dependencies["@evex/linejs"].split("@").at(-1),
  sequence:Number(build.split("-jc.")[1]),expires:Date.now()+14*86400000,
  size:statSync(file).size,sha256:hash.digest("hex"),notes,profile:"compatible-v1"});
const key=createPrivateKey(readFileSync(0));
const envelope={payload,signature:sign(null,Buffer.from(payload),key).toString("base64")};
verifiedRelease(envelope,JSON.parse(readFileSync("electron/update-keys.json")),1);
console.log(JSON.stringify(envelope));
