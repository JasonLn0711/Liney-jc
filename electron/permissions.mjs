import { isPermittedNavigation } from "./navigation.mjs";

// Calls run in the managed native helpers. Notifications use the privacy-aware
// desktop bridge. The renderer only needs a sanitized clipboard write.
export function grantPermission(permission, url, devUrl) {
  return permission === "clipboard-sanitized-write" && isPermittedNavigation(url, devUrl);
}

export function installPermissions(session, devUrl) {
  session.setPermissionCheckHandler((contents, permission, origin) =>
    Boolean(contents && grantPermission(permission, origin, devUrl) &&
      isPermittedNavigation(contents.getURL(), devUrl)));
  session.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(Boolean(contents && details.isMainFrame &&
      grantPermission(permission, details.requestingUrl, devUrl) &&
      isPermittedNavigation(contents.getURL(), devUrl))));
  session.setDevicePermissionHandler(() => false);
}
