import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { channelFromManifest, resolveRuntimePaths } from "./runtime-paths.mjs";

describe("channelFromManifest", () => {
  test("accepts only an explicit stable marker", () => {
    expect(channelFromManifest({ lineyChannel: "stable" })).toBe("stable");
  });

  test("falls back to preview for missing, unknown or broken manifests", () => {
    expect(channelFromManifest({})).toBe("preview");
    expect(channelFromManifest({ lineyChannel: "stable-ish" })).toBe("preview");
    expect(channelFromManifest(null)).toBe("preview");
    expect(channelFromManifest(undefined)).toBe("preview");
  });
});

describe("resolveRuntimePaths", () => {
  const defaults = { home: "/home/test", xdgDataHome: "/data", buildChannel: "stable" };
  const env = {
    LINEY_DATA_DIR: "/data/liney", LINEY_CONFIG_DIR: "/config/liney",
    LINEY_CREDENTIAL_NAMESPACE: "stable", LINEY_ELECTRON_STABLE: "1",
    XDG_CONFIG_HOME: "/config",
  };

  for (const [channel, name] of Object.entries({
    dev: "liney-jc-dev", preview: "liney-jc-preview", stable: "liney-jc",
  })) {
    test(`${channel} ignores all inherited upstream profile settings`, () => {
      const paths = resolveRuntimePaths({
        ...defaults, env, isPackaged: channel !== "dev",
        buildChannel: channel === "preview" ? "preview" : "stable",
      });
      expect(paths).toEqual({
        channel, stateDir: join("/data", name), configDir: join("/config", name),
        credentialNamespace: name,
      });
    });
  }

  test("missing channel metadata falls back to preview", () => {
    const paths = resolveRuntimePaths({ ...defaults, env, isPackaged: true, buildChannel: undefined });
    expect(paths.channel).toBe("preview");
  });

  test("test profiles use separate storage and keyring namespaces", () => {
    const root = mkdtempSync(join(tmpdir(), "liney-jc-test-"));
    const real = join(root, "real");
    const alias = join(root, "alias");
    mkdirSync(real);
    symlinkSync(real, alias);
    const profile = (dir: string) => resolveRuntimePaths({
      ...defaults, isPackaged: false, env: { ...env, LINEY_JC_TEST_ROOT: dir },
    });
    const paths = profile(real);
    expect(paths.stateDir).toBe(join(real, "liney-jc-dev"));
    expect(paths.configDir).toBe(join(real, "config", "liney-jc-dev"));
    expect(paths.credentialNamespace).toMatch(/^liney-jc-dev-custom-[0-9a-f]{12}$/);
    expect(profile(alias).credentialNamespace).toBe(paths.credentialNamespace);
    expect(profile(root).credentialNamespace).not.toBe(paths.credentialNamespace);
  });
});
