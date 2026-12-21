import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveDownloadFolder, resolveDownloadRoot, uniqueDownloadPath } from "./download-paths.mjs";

describe("download paths", () => {
  test("creates and reuses a private subfolder without following redirects", () => {
    const homePath = mkdtempSync(join(tmpdir(), "liney-home-"));
    const downloadsPath = join(homePath, "Downloads");
    const folder = join(downloadsPath, "liney-jc-downloads");
    const resolve = () => resolveDownloadFolder({ homePath, downloadsPath });
    try {
      mkdirSync(downloadsPath);
      expect(resolve()).toBe(folder);
      expect(resolve()).toBe(folder);
      rmSync(folder, { recursive: true });
      symlinkSync(homePath, folder);
      expect(resolve()).toBe(downloadsPath);
    } finally {
      rmSync(homePath, { recursive: true });
    }
  });

  test("keeps a real Downloads folder", () => {
    const home = "/home/user";
    expect(resolveDownloadRoot({
      downloadsPath: join(home, "Downloads"),
      homePath: home,
      isDirectory: () => true,
      isWritable: () => true,
    })).toBe(join(home, "Downloads"));
  });

  test("falls back to ~/Downloads when XDG resolves downloads to the home folder", () => {
    const home = "/home/user";
    expect(resolveDownloadRoot({
      downloadsPath: home,
      homePath: home,
      isDirectory: (value) => value === join(home, "Downloads") || value === home,
      isWritable: () => true,
    })).toBe(join(home, "Downloads"));
  });

  test("uses the home folder only when no writable Downloads folder exists", () => {
    const home = "/home/user";
    expect(resolveDownloadRoot({
      downloadsPath: home,
      homePath: home,
      isDirectory: (value) => value === home,
      isWritable: (value) => value === home,
    })).toBe(home);
  });

  test("does not clobber an existing file", () => {
    const folder = mkdtempSync(join(tmpdir(), "liney-download-"));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "report"), "x");
    expect(uniqueDownloadPath(folder, "report")).toBe(join(folder, "report-1"));
    writeFileSync(join(folder, "report.png"), "x");
    expect(uniqueDownloadPath(folder, "report.png")).toBe(join(folder, "report-1.png"));
    writeFileSync(join(folder, "report-1.png"), "x");
    expect(uniqueDownloadPath(folder, "report.png")).toBe(join(folder, "report-2.png"));
  });
});
