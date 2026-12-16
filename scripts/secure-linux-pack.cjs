const { execFileSync } = require("node:child_process");

// Electron zip entries can be writable by everyone after extraction on Linux.
module.exports = async ({ appOutDir, electronPlatformName }) => {
  if (electronPlatformName === "linux") {
    execFileSync("chmod", ["-R", "go-w", "--", appOutDir]);
  }
};
