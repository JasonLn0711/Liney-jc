import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * electron-builder reads `${version}` and `${arch}` from the argument array.
 * They must never pass through a shell, which would expand them to empty.
 */
export function buildArgs(channel, targets = ["AppImage", "deb", "rpm"]) {
  const args = ["--linux", ...targets, "--publish", "never"];
  if (channel === "stable") {
    args.push(
      "--config.appId=io.github.jasonln0711.LineyJC",
      "--config.extraMetadata.lineyChannel=stable",
      "--config.extraMetadata.desktopName=io.github.jasonln0711.LineyJC",
      "--config.appImage.artifactName=LineyJC-${version}-${arch}.AppImage",
      "--config.deb.artifactName=LineyJC-${version}-${arch}.deb",
      "--config.rpm.artifactName=LineyJC-${version}-${arch}.rpm",
      "--config.linux.desktop.entry.StartupWMClass=io.github.jasonln0711.LineyJC",
    );
  } else {
    args.push(
      // Preview is a separate operating-system application so it can be
      // installed next to stable without replacing /opt/LineyJC.
      "--config.productName=LineyJCPreview",
      "--config.extraMetadata.name=liney-jc-preview",
      "--config.extraMetadata.lineyChannel=preview",
      "--config.extraMetadata.desktopName=io.github.jasonln0711.LineyJC.Preview",
      "--config.linux.executableName=liney-jc-preview",
      "--config.deb.packageName=liney-jc-preview",
      "--config.rpm.packageName=liney-jc-preview",
    );
  }
  return args;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function main() {
  process.umask(0o022);
  run(process.execPath, ["scripts/jc-version.mjs"]);
  const [, , requestedChannel, ...targets] = process.argv;
  const channel = requestedChannel === "stable" ? "stable" : "preview";
  if (!targets.length || targets.includes("AppImage")) {
    const generator = readFileSync(join(root, "node_modules/app-builder-lib/out/targets/appimage/appImageUtil.js"), "utf8");
    if (!generator.includes("Liney JC requires Chromium's sandbox") || generator.includes("--no-sandbox")) {
      throw new Error("Missing JC AppImage sandbox patch. Restore the frozen dependencies before packaging.");
    }
  }
  console.log(`Building Liney JC ${channel} packages`);
  run("npm", ["run", "electron:engine"]);
  run("npm", ["run", "electron:web"]);
  run("npm", ["run", "electron:helpers"]);
  run(join(root, "node_modules", ".bin", "electron-builder"), buildArgs(channel, targets.length ? targets : undefined));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
