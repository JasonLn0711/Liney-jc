import { BaseStorage, type Storage } from "./linejs/adapter";
import { spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  lstatSync,
  rmSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

type JsonRecord = Record<string, unknown>;
type StoredValue = Storage["Value"];

const CREDENTIAL_KIND = "credential";
const REFRESH_KIND = "refresh-token";

type KeyringRunner = typeof spawnSync;

function runNativeKeyring(
  binary: string,
  args: string[],
  runner: KeyringRunner,
  input?: string,
): { ok: boolean; stdout: string } {
  const result = runner(binary, args, {
    ...(input !== undefined ? { input } : {}),
    encoding: "utf8",
    timeout: 5_000,
    stdio: ["pipe", "pipe", "pipe"],
  });
  if (result.error || result.signal || result.status !== 0) {
    return { ok: false, stdout: "" };
  }
  return { ok: true, stdout: String(result.stdout ?? "").trim() };
}

export function nativeKeyringSidecarAvailable(
  binary = process.env.LINEY_JC_WALLET_BINARY,
  runner: KeyringRunner = spawnSync,
): boolean {
  if (!binary) return false;
  const result = runNativeKeyring(binary, ["--liney-keyring-probe"], runner);
  if (!result.ok) return false;
  try {
    return Boolean((JSON.parse(result.stdout) as { available?: unknown }).available);
  } catch {
    return false;
  }
}

export class LineyKeyring {
  private availableValue: boolean;
  private lastProbeAt: number;
  private readonly binary?: string;
  private readonly runner: KeyringRunner;
  private readonly namespace: string;
  private readonly now: () => number;

  constructor(
    binary = process.env.LINEY_JC_WALLET_BINARY,
    runner: KeyringRunner = spawnSync,
    namespace = "",
    now: () => number = () => Date.now(),
  ) {
    this.binary = binary;
    this.runner = runner;
    this.namespace = String(namespace ?? "").trim();
    this.now = now;
    this.lastProbeAt = now();
    this.availableValue = nativeKeyringSidecarAvailable(binary, runner);
  }

  get available(): boolean {
    return this.availableValue;
  }

  /**
   * Re-probe after the user unlocks the desktop keyring. The normal getter is
   * cached so auth paths never block on a synchronous D-Bus probe.
   */
  refreshAvailability(force = false): boolean {
    const now = this.now();
    if (!force && now - this.lastProbeAt < 10_000) return this.availableValue;
    this.lastProbeAt = now;
    this.availableValue = nativeKeyringSidecarAvailable(this.binary, this.runner);
    return this.availableValue;
  }

  private kind(kind: string): string {
    return this.namespace ? `liney:${this.namespace}:${kind}` : kind;
  }

  get(kind: string): string | null {
    if (!this.availableValue || !this.binary) return null;
    const result = runNativeKeyring(
      this.binary,
      ["--liney-keyring-get", "--kind", this.kind(kind)],
      this.runner,
    );
    if (!result.ok) { this.availableValue = false; return null; }
    try {
      const parsed = JSON.parse(result.stdout) as { available?: unknown; value?: unknown };
      if (!parsed.available || (parsed.value !== null && typeof parsed.value !== "string")) {
        this.availableValue = false;
        return null;
      }
      return parsed.value as string | null;
    } catch {
      this.availableValue = false;
      return null;
    }
  }

  set(kind: string, value: string): boolean {
    if (!this.availableValue || !this.binary || !value) return false;
    const result = runNativeKeyring(
      this.binary,
      ["--liney-keyring-set", "--kind", this.kind(kind)],
      this.runner,
      value,
    );
    if (!result.ok) return false;
    return this.get(kind) === value;
  }

  clear(kind: string): boolean {
    if (!this.availableValue || !this.binary) return false;
    return runNativeKeyring(
      this.binary,
      ["--liney-keyring-clear", "--kind", this.kind(kind)],
      this.runner,
    ).ok;
  }
}

export type AuthCredential = {
  accessToken: string;
  refreshToken?: string;
  expire?: number;
};

export type CredentialPersistenceMode = "wallet" | "locked" | "session-only";

const MASTER = "session-key";
const SESSION_AAD = "liney-jc-session-v2";

export function ensurePrivateDirectory(path: string): void {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error("Unsafe profile directory");
  mkdirSync(path, { recursive: true, mode: 0o700 });
  try { chmodSync(path, 0o700); } catch { /* best effort on non-POSIX filesystems */ }
}

export function atomicWriteJson(path: string, value: unknown, mode = 0o600): void {
  ensurePrivateDirectory(dirname(path));
  const temp = `${path}.tmp-${process.pid}-${Date.now()}`;
  const fd = openSync(temp, "wx", mode);
  try {
    writeFileSync(fd, JSON.stringify(value, null, 2), "utf8");
    try { fsyncSync(fd); } catch { /* some virtual filesystems do not support fsync */ }
  } finally {
    closeSync(fd);
  }
  try { chmodSync(temp, mode); } catch { /* best effort */ }
  try {
    renameSync(temp, path);
    try { chmodSync(path, mode); } catch { /* best effort */ }
  } catch (error) {
    try { unlinkSync(temp); } catch { /* preserve original failure */ }
    throw error;
  }
}


type Snapshot = { data: Record<string, StoredValue>; credential: AuthCredential | null };

function record(value: unknown): JsonRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid session");
  return value as JsonRecord;
}

function readPrivate(path: string): string {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error("Unexpected session file");
  chmodSync(path, 0o600);
  return readFileSync(path, "utf8");
}

function decrypt(path: string, key: Buffer, version: 1 | 2, aad: string): JsonRecord {
  const box = record(JSON.parse(readPrivate(path)));
  if (box.version !== version || box.algorithm !== "aes-256-gcm") throw new Error("Invalid session format");
  const nonce = Buffer.from(String(box.nonce), "base64");
  const tag = Buffer.from(String(box.tag), "base64");
  if (nonce.length !== 12 || tag.length !== 16) throw new Error("Invalid session format");
  const cipher = createDecipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(aad));
  cipher.setAuthTag(tag);
  const bytes = Buffer.concat([cipher.update(Buffer.from(String(box.ciphertext), "base64")), cipher.final()]);
  return record(JSON.parse(bytes.toString("utf8")));
}

// Phase 1's helper never accepted JC namespaces. Import only JC files; never
// look up the upstream application's unqualified Secret Service items.
export class SecureLineStorage extends BaseStorage {
  private snapshot: Snapshot = { data: {}, credential: null };
  private key?: Buffer;
  private readonly dir: string;
  private readonly vault: string;
  private readonly legacy: string[];
  private readonly marker: string;
  private readonly aad: string;
  private mode: CredentialPersistenceMode;
  constructor(
    sessionPath: string,
    private readonly wallet: LineyKeyring | null,
    configDir = dirname(sessionPath),
    namespace = "liney-jc-engine",
    private readonly onWriteFailure?: () => void,
  ) {
    super();
    this.dir = dirname(sessionPath);
    this.vault = join(this.dir, "session-v2.enc");
    this.marker = join(this.dir, "signout-pending");
    this.aad = SESSION_AAD + ":" + namespace;
    this.legacy = [sessionPath, join(this.dir, "auth.json"),
      join(this.dir, "credential-fallback-" + namespace + ".enc"),
      join(configDir, "credential-fallback-" + namespace + ".key")];
    this.mode = wallet ? "locked" : "session-only";
    if (wallet) this.open();
  }

  get persistenceMode() { return this.mode; }
  get walletAvailable() { return this.mode === "wallet"; }
  get credential(): AuthCredential | null {
    const saved = this.snapshot.credential;
    if (!saved || this.mode === "locked") return null;
    const refreshToken = this.snapshot.data.refreshToken;
    return { ...saved, ...(typeof refreshToken === "string" ? { refreshToken } : {}) };
  }

  retry(): void {
    if (!this.wallet || this.mode !== "locked") return;
    this.wallet.refreshAvailability(true);
    this.open();
  }

  private open(): void {
    if (!this.wallet?.available) return;
    try {
      if (existsSync(this.marker)) this.erase();
      if (existsSync(this.vault)) {
        const raw = this.wallet.get(MASTER);
        if (!raw) return;
        this.key = Buffer.from(raw, "base64");
        const result = decrypt(this.vault, this.key, 2, this.aad);
        record(result.data);
        if (result.credential !== null && typeof record(result.credential).accessToken !== "string") {
          throw new Error("Invalid credential");
        }
        this.snapshot = result as Snapshot;
      } else if (this.legacy.some(path => existsSync(path))) {
        this.importLegacy();
      }
      for (const path of this.legacy) rmSync(path, { force: true });
      this.mode = "wallet";
    } catch {
      // A locked keyring, a corrupt legacy file and a bad GCM tag all preserve
      // the originals. Never initialize an empty vault over an unreadable one.
      this.forget();
    }
  }

  private importLegacy(): void {
    const [session, auth, enc, keyFile] = this.legacy;
    const data = existsSync(session) ? record(JSON.parse(readPrivate(session))) : {};
    let credential = existsSync(auth) ? record(JSON.parse(readPrivate(auth))) : null;
    if (existsSync(enc)) {
      const key = Buffer.from(readPrivate(keyFile).trim(), "base64");
      const old = decrypt(enc, key, 1, "liney-credential-fallback-v1");
      key.fill(0);
      if (old[CREDENTIAL_KIND]) credential = record(JSON.parse(String(old[CREDENTIAL_KIND])));
      if (old[REFRESH_KIND]) data.refreshToken = old[REFRESH_KIND];
    }
    if (credential && typeof credential.accessToken !== "string") throw new Error("Invalid legacy auth");
    if (credential?.refreshToken && !data.refreshToken) data.refreshToken = credential.refreshToken;
    if (credential?.expire && !data.expire) data.expire = credential.expire;
    if (credential) delete credential.refreshToken;
    const next = { data: data as Snapshot["data"], credential: credential as AuthCredential | null };
    this.persist(next);
    this.snapshot = next;
  }

  // Synchronous, atomic operations on the engine worker. Exactly one key
  // retrieval per restored session. LINEJS reads never launch a subprocess.
  private persist(next: Snapshot): void {
    if (!this.wallet) return;
    if (!this.key) {
      if (existsSync(this.vault)) throw new Error("Session locked");
      const key = randomBytes(32);
      if (!this.wallet.set(MASTER, key.toString("base64"))) {
        key.fill(0);
        throw new Error("Wallet write failed");
      }
      this.key = key;
    }
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    cipher.setAAD(Buffer.from(this.aad));
    const plaintext = JSON.stringify(next);
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const stage = this.vault + ".stage-" + randomBytes(12).toString("hex");
    try {
      atomicWriteJson(stage, {
        version: 2, algorithm: "aes-256-gcm", nonce: nonce.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64"),
      });
      if (JSON.stringify(decrypt(stage, this.key, 2, this.aad)) !== plaintext) throw new Error("Session verification failed");
      renameSync(stage, this.vault);
    } finally {
      rmSync(stage, { force: true });
    }
  }

  private commit(next: Snapshot): void {
    if (this.mode === "locked") throw new Error("Unlock the Liney JC wallet first");
    try { this.persist(next); }
    catch {
      this.forget();
      this.onWriteFailure?.();
      throw new Error("Could not save the protected session");
    }
    this.snapshot = next;
  }

  prepareLogin(): void {
    if (!this.key && this.wallet) this.commit(this.snapshot);
  }
  saveCredential(credential: AuthCredential): void {
    const {refreshToken, ...token} = credential;
    const data = refreshToken ? {...this.snapshot.data, refreshToken} : this.snapshot.data;
    this.commit({ data, credential: token });
  }
  dropCredential(): void {
    const data = this.getAll();
    delete data.refreshToken;
    this.commit({ data, credential: null });
  }
  async set(key: string, value: StoredValue): Promise<void> {
    if (/^(password|passphrase)$/i.test(key)) throw new Error("Passwords cannot be stored");
    if (this.mode === "locked") throw new Error("Session locked");
    if (this.snapshot.data[key] === value) return;
    this.commit({ ...this.snapshot, data: { ...this.snapshot.data, [key]: value } });
  }
  async get(key: string): Promise<StoredValue | undefined> {
    return Object.hasOwn(this.snapshot.data, key) ? this.snapshot.data[key] : undefined;
  }
  getAll() { return { ...this.snapshot.data }; }
  async delete(key: string): Promise<void> {
    const data = this.getAll();
    delete data[key];
    this.commit({ ...this.snapshot, data });
  }
  async migrate(storage: BaseStorage): Promise<void> {
    for (const [key, value] of Object.entries(this.snapshot.data)) await storage.set(key, value);
  }
  lock(): void { this.forget(); }
  private forget(): void {
    this.key?.fill(0);
    this.key = undefined;
    this.snapshot = { data: {}, credential: null };
    this.mode = this.wallet ? "locked" : "session-only";
  }
  private erase(): void {
    const wallet = this.wallet!;
    for (const path of [this.vault, ...this.legacy]) rmSync(path, { force: true });
    if (!wallet.clear(MASTER) || wallet.get(MASTER) !== null || !wallet.available) {
      throw new Error("Wallet cleanup pending");
    }
    rmSync(this.marker, { force: true });
  }
  async clear(): Promise<void> {
    this.forget();
    if (!this.wallet) return;
    // A failed clear must never allow a later restore of the signed-out session.
    atomicWriteJson(this.marker, { pending: true });
    this.erase();
    this.mode = "wallet";
  }
}

export function credentialPersistenceStatus(storage: SecureLineStorage): CredentialPersistenceMode {
  return storage.persistenceMode;
}
