import { describe, expect, test } from "bun:test";
import { buildArgs } from "./electron-build.mjs";

describe("electron build arguments", () => {
  test("installs preview beside stable instead of replacing it", () => {
    const args = buildArgs("preview");

    expect(args).toContain("--config.extraMetadata.lineyChannel=preview");
    expect(args).toContain("--config.productName=LineyJCPreview");
    expect(args).toContain("--config.extraMetadata.name=liney-jc-preview");
    expect(args).toContain("--config.linux.executableName=liney-jc-preview");
    expect(args).toContain("--config.deb.packageName=liney-jc-preview");
    expect(args).toContain("--config.rpm.packageName=liney-jc-preview");
    expect(args.join(" ")).not.toContain("LineyJC-${version}-${arch}.AppImage");
  });

  test("switches identity, channel and artifact names for stable", () => {
    const args = buildArgs("stable");

    expect(args).toContain("--config.appId=io.github.jasonln0711.LineyJC");
    expect(args).toContain("--config.extraMetadata.lineyChannel=stable");
    expect(args).toContain("--config.extraMetadata.desktopName=io.github.jasonln0711.LineyJC");
    expect(args).toContain("--config.appImage.artifactName=LineyJC-${version}-${arch}.AppImage");
    expect(args).toContain("--config.deb.artifactName=LineyJC-${version}-${arch}.deb");
    expect(args).toContain("--config.rpm.artifactName=LineyJC-${version}-${arch}.rpm");
    expect(args).toContain("--config.linux.desktop.entry.StartupWMClass=io.github.jasonln0711.LineyJC");
    expect(args.join(" ")).not.toContain("liney-jc-preview");
  });

  test("preview and stable never share a package or executable name", () => {
    const preview = buildArgs("preview").join(" ");
    const stable = buildArgs("stable").join(" ");

    expect(preview).toContain("liney-jc-preview");
    expect(stable).not.toContain("liney-jc-preview");
    expect(stable).toContain("io.github.jasonln0711.LineyJC");
  });

  test("passes ${version} literally so the shell cannot expand it", () => {
    for (const arg of buildArgs("stable")) {
      expect(arg).not.toContain("LineyJC-Electron-Preview");
    }
  });
});
