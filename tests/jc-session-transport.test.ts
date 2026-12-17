import { test, expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("desktop, database and SDK agree over a real Node Unix socket", () => {
  const root = mkdtempSync(join(tmpdir(), "jc-node-"));
  try {
    const target = join(root, "transport.mjs");
    execFileSync(
      process.execPath,
      ["build", "tests/jc-session-fixture.ts", "--target=node", "--outfile", target],
      { stdio: "pipe" },
    );
    const log = execFileSync("node", ["--no-warnings", target], { encoding: "utf8", timeout: 12000 });
    expect(JSON.parse(log).ok).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 15000);

test("session commands preserve the PTY, JSONL, raw PNG and exit contracts", () => {
  const log = execFileSync("python3", ["scripts/jc-session-cli-check.py"], {
    encoding: "utf8",
    timeout: 20000,
  });
  expect(log).toContain("30-column terminal passed");
}, 25000);

test("native image isolation, PNG structure, metadata and orientation", () => {
  const log = execFileSync("python3", ["scripts/jc-image-check.py"], { encoding: "utf8", timeout: 10000 });
  expect(log).toContain("16 invalid inputs rejected");
}, 12000);
