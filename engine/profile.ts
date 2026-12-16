import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { workerData } from "node:worker_threads";

// Electron supplies the selected JC profile. Standalone RPC uses a fourth profile.
const testRoot = process.env.LINEY_JC_TEST_ROOT?.trim();
const root = testRoot || process.env.XDG_DATA_HOME || join(homedir(), ".local/share");
export const stateDir: string = workerData?.stateDir || resolve(root, "liney-jc-engine");
export const configDir: string = workerData?.configDir || join(stateDir, "config");
export const credentialNamespace: string = workerData?.credentialNamespace || (
  testRoot
    ? "liney-jc-engine-" + createHash("sha256").update(stateDir).digest("hex").slice(0, 12)
    : "liney-jc-engine"
);

for (const dir of [stateDir, configDir]) {
  if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error("Refusing a symlinked Liney JC profile");
  }
}

export const temporarySession = workerData?.temporary === true;
