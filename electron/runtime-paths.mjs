import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const CHANNEL_DIRS = {
  stable: "liney-jc",
  preview: "liney-jc-preview",
  dev: "liney-jc-dev",
};

/**
 * Canonicalise the parent directory (which normally already exists) and keep
 * the final component. This is stable whether or not Liney has created the
 * data directory yet, and it folds symlinked home/data roots together.
 */
function canonicalPath(value) {
  const absolute = resolve(value);
  try {
    return join(realpathSync(dirname(absolute)), basename(absolute));
  } catch {
    return absolute;
  }
}

function customNamespace(explicitDataDir) {
  return "custom-" + createHash("sha256").update(canonicalPath(explicitDataDir)).digest("hex").slice(0, 12);
}

/**
 * Only the packaged manifest can declare a stable build. Unknown or missing
 * values must fall back to preview so a broken build never claims stability.
 */
export function channelFromManifest(manifest) {
  return manifest && manifest.lineyChannel === "stable" ? "stable" : "preview";
}

// JC accepts a parent for disposable profiles. Never inherit upstream profile overrides.
export function resolveRuntimePaths({ isPackaged, env = {}, home, xdgDataHome, buildChannel }) {
  const channel = isPackaged ? (buildChannel === "stable" ? "stable" : "preview") : "dev";
  const name = CHANNEL_DIRS[channel];
  const testRoot = env.LINEY_JC_TEST_ROOT?.trim();
  const dataRoot = testRoot || xdgDataHome || join(home, ".local/share");
  const configRoot = testRoot ? join(testRoot, "config") : env.XDG_CONFIG_HOME || join(home, ".config");
  const stateDir = resolve(dataRoot, name);
  const configDir = resolve(configRoot, name);
  const credentialNamespace = testRoot ? name + "-" + customNamespace(stateDir) : name;
  return { channel, stateDir, configDir, credentialNamespace };
}
