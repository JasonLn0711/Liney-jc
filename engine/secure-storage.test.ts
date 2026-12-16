import { createCipheriv, randomBytes } from "node:crypto";
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LineyKeyring,
  SecureLineStorage,
  nativeKeyringSidecarAvailable,
} from "./secure-storage";

const unavailableKeyring = {
  available: false,
  get: () => null,
  set: () => false,
  clear: () => false,
} as unknown as LineyKeyring;

function createMemoryKeyring() {
  const values = new Map<string, string>();
  const keyring = {
    available: true,
    get: (kind: string) => values.get(kind) ?? null,
    set: (kind: string, value: string) => {
      values.set(kind, value);
      return true;
    },
    clear: (kind: string) => {
      values.delete(kind);
      return true;
    },
  } as unknown as LineyKeyring;
  return { keyring, values };
}

describe("secure storage", () => {
  test("detects the bundled native keyring backend directly", () => {
    const available = (() => ({
      error: undefined,
      status: 0,
      signal: null,
      stdout: '{"available":true}',
      stderr: "",
    })) as unknown as typeof spawnSync;
    const unavailable = (() => ({
      error: undefined,
      status: 0,
      signal: null,
      stdout: '{"available":false}',
      stderr: "",
    })) as unknown as typeof spawnSync;
    expect(nativeKeyringSidecarAvailable("/tmp/liney-media-test", available)).toBe(true);
    expect(nativeKeyringSidecarAvailable("/tmp/liney-media-test", unavailable)).toBe(false);
  });

  test.each(["stable", "liney-jc", "liney-jc-dev", "liney-jc-preview", "liney-jc-engine"])(
    "uses only the selected Wallet namespace %s", (namespace) => {
      const calls: string[][] = [];
      const runner = ((_binary: string, args: string[]) => {
        if (args[0] === "--liney-keyring-probe") {
          return { status: 0, signal: null, stdout: '{"available":true}', stderr: "" };
        }
        calls.push(args);
        return { status: 0, signal: null, stdout: '{"available":true,"value":"stored"}', stderr: "" };
      }) as unknown as typeof spawnSync;
      const keyring = new LineyKeyring("/tmp/liney-media-test", runner, namespace);

      expect(keyring.get("session-key")).toBe("stored");
      expect(calls).toEqual([["--liney-keyring-get", "--kind", `liney:${namespace}:session-key`]]);
    },
  );

  test("re-probes an unavailable keyring after the retry window", () => {
    let now = 0;
    let probes = 0;
    const runner = ((_binary: string, args: string[]) => {
      if (args[0] === "--liney-keyring-probe") {
        probes += 1;
        return {
          status: 0,
          signal: null,
          stdout: JSON.stringify({ available: probes > 1 }),
          stderr: "",
        };
      }
      return { status: 0, signal: null, stdout: '{"available":true}', stderr: "" };
    }) as unknown as typeof spawnSync;
    const keyring = new LineyKeyring("/tmp/liney-media-test", runner, "", () => now);

    expect(keyring.available).toBe(false);
    now = 11_000;
    expect(keyring.refreshAvailability()).toBe(true);
    expect(keyring.available).toBe(true);
  });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "jc-session-"));
  return { root, legacy: join(root, "linejs-session.json"), file: join(root, "session-v2.enc"),
    auth: join(root, "auth.json"), ...createMemoryKeyring() };
}

test("private, group and opaque keys, rotated credentials and refresh survive a cold open", async () => {
  const { legacy, file, keyring, values } = fixture();
  const store = new SecureLineStorage(legacy, keyring);
  store.prepareLogin();
  await store.set("e2ee:private", JSON.stringify({ privKey: "private-marker" }));
  await store.set("e2ee:group", "group-marker");
  await store.set("unknown", { nested: { token: "nested-marker" } } as any);
  await store.set("refreshToken", "refresh-marker");
  store.saveCredential({accessToken: "first-marker"});
  const first = JSON.parse(readFileSync(file, "utf8"));
  store.saveCredential({accessToken: "second-marker"});
  const bytes = readFileSync(file, "utf8");
  expect(bytes).not.toContain("marker");
  expect(bytes).not.toContain(values.get("session-key")!);
  expect(JSON.parse(bytes).nonce).not.toEqual(first.nonce);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(existsSync(legacy)).toBe(false);
  expect([...values.keys()]).toEqual(["session-key"]);
  const reopened = new SecureLineStorage(legacy, keyring);
  expect(reopened.credential).toEqual({ accessToken: "second-marker", refreshToken: "refresh-marker" });
  keyring.get = () => { throw new Error("unexpected keyring lookup"); };
  for (let i = 0; i < 150; i++) expect(await reopened.get("e2ee:group")).toBe("group-marker");
  reopened.dropCredential();
  expect(reopened.credential).toBeNull();
  expect(await reopened.get("refreshToken")).toBeUndefined();
  expect(await reopened.get("e2ee:private")).toContain("private-marker");
  expect(await reopened.set("password", "secret").then(() => false, () => true)).toBe(true);
});

test("locked, damaged and wrong-profile sessions are never overwritten", async () => {
  const { legacy, file, keyring } = fixture();
  const store = new SecureLineStorage(legacy, keyring);
  await store.set("alias", "private-marker");
  const original = readFileSync(file, "utf8");
  for (const other of [new SecureLineStorage(legacy, unavailableKeyring),
    new SecureLineStorage(legacy, keyring, undefined, "liney-jc-preview"),
    new SecureLineStorage(legacy, createMemoryKeyring().keyring)]) {
    expect(other.persistenceMode).toBe("locked");
    expect(() => other.prepareLogin()).toThrow();
    expect(readFileSync(file, "utf8")).toEqual(original);
  }
  const box = JSON.parse(original);
  box.tag = Buffer.alloc(16).toString("base64");
  writeFileSync(file, JSON.stringify(box));
  const damaged = new SecureLineStorage(legacy, keyring);
  expect(damaged.persistenceMode).toEqual("locked");
  expect(await damaged.get("alias")).toBeUndefined();
  expect(readFileSync(file, "utf8")).toBe(JSON.stringify(box));
});

test("unavailable wallet preserves originals and verified migration removes old files", async () => {
  const { legacy, auth, file, keyring, root } = fixture();
  writeFileSync(legacy, JSON.stringify({secret: "key-marker"}));
  writeFileSync(auth, JSON.stringify({accessToken: "access-marker"}));
  const enc = join(root, "credential-fallback-liney-jc-engine.enc");
  const keyFile = join(root, "credential-fallback-liney-jc-engine.key");
  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from("liney-credential-fallback-v1"));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({"refresh-token": "refresh-marker"})), cipher.final()]);
  writeFileSync(keyFile, key.toString("base64"));
  writeFileSync(enc, JSON.stringify({version:1, algorithm:"aes-256-gcm", nonce:nonce.toString("base64"),
    tag:cipher.getAuthTag().toString("base64"), ciphertext:ciphertext.toString("base64")}));
  const broken = createMemoryKeyring().keyring;
  broken.set = () => false;
  for (const wallet of [unavailableKeyring, broken]) {
    const wait = new SecureLineStorage(legacy, wallet);
    expect(wait.persistenceMode).toBe("locked");
    expect(wait.credential).toBeNull();
    expect([legacy, auth, enc, keyFile].every(existsSync)).toBe(true);
    expect(existsSync(file)).toBe(false);
  }
  const migrated = new SecureLineStorage(legacy, keyring);
  expect(migrated.credential).toEqual({accessToken:"access-marker",refreshToken:"refresh-marker"});
  expect([legacy, auth, enc, keyFile].some(existsSync)).toBe(false);
  expect(readFileSync(file, "utf8")).not.toContain("marker");
  expect(await new SecureLineStorage(legacy, keyring).get("secret")).toBe("key-marker");
});

test("lost fallback key preserves unreadable vault, temporary mode never touches disk", async () => {
  const { legacy, file, root, keyring } = fixture();
  const enc = join(root, "credential-fallback-liney-jc-engine.enc");
  writeFileSync(enc, "original");
  expect(new SecureLineStorage(legacy, keyring).persistenceMode).toBe("locked");
  const temp = new SecureLineStorage(legacy, null);
  temp.saveCredential({accessToken: "test"});
  await temp.set("e2ee", "test-key");
  expect(temp.persistenceMode).toBe("session-only");
  expect(existsSync(file)).toBe(false);
  await temp.clear();
  expect(readFileSync(enc, "utf8")).toBe("original");
  expect(temp.credential).toBeNull();
});

test("interrupted sign-out is retried before restore, never reuses old credentials", async () => {
  const { legacy, file, keyring, values } = fixture();
  const store = new SecureLineStorage(legacy, keyring);
  store.saveCredential({accessToken:"old"});
  const clear = keyring.clear;
  keyring.clear = () => false;
  await expect(store.clear()).rejects.toThrow();
  expect(existsSync(file)).toBe(false);
  expect(new SecureLineStorage(legacy, keyring).persistenceMode).toBe("locked");
  keyring.clear = clear;
  const restarted = new SecureLineStorage(legacy, keyring);
  expect(restarted.credential).toBeNull();
  expect(restarted.persistenceMode).toBe("wallet");
  expect(values.size).toBe(0);
});
