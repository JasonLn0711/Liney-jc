import { expect, test } from "bun:test";
import { grantPermission, installPermissions } from "./permissions.mjs";
test("only trusted clipboard writes pass both Electron permission paths", () => {
  const url = "lineyapp://app/index.html";
  const contents = { getURL: () => url };
  let request: any, check: any, device: any;
  installPermissions({
    setPermissionCheckHandler: (handler: any) => { check = handler; },
    setPermissionRequestHandler: (handler: any) => { request = handler; },
    setDevicePermissionHandler: (handler: any) => { device = handler; },
  }, "");
  for (const permission of ["media", "display-capture", "notifications", "clipboard-read", "geolocation",
    "midi", "openExternal", "unknown", "clipboard-sanitized-write"]) {
    const allow = permission === "clipboard-sanitized-write";
    expect(check(contents, permission, url)).toBe(allow);
    request(contents, permission, (ok: boolean) => expect(ok).toBe(allow), { isMainFrame: true, requestingUrl: url });
    request(contents, permission, (ok: boolean) => expect(ok).toBe(false), { isMainFrame: false, requestingUrl: url });
    expect(grantPermission(permission, "lineyapp://app.example/", "")).toBe(false);
  }
  expect(device({})).toBe(false);
});
