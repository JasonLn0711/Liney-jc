import { expect, test } from "bun:test";
import { resolveUpdaterConfig } from "./updater-config.mjs";

for (const channel of ["dev", "preview", "stable"]) {
  test(`JC disables updates on ${channel} even with inherited feed settings`, () => {
    const options = { channel, version: "1.3.25-jc.1", isPackaged: true,
      packageKind: "deb", feedUrlEnv: "https://example.invalid/" };
    const config = resolveUpdaterConfig(options);
    expect(config).toMatchObject({ channel, managed: true, status: "unconfigured" });
    expect(config).not.toHaveProperty("provider");
    expect(config).not.toHaveProperty("installer");
  });
}
