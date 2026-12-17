import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Database } from "./runtime/sqlite";

type Room = { id: string; name: string; kind: string; unread: number; latest: number };
type Grant = {
  id: string;
  name: string;
  revision: string;
  scope: "read" | "draft";
  dm: boolean;
  group: boolean;
  include: string[];
  exclude: string[];
};
type Row = { chat_id: string; digest: string; scope: string };

// Keep the existing logout, clear and downgrade deletion paths. Old clients
// accept only literal "read" and "draft" scopes, never this versioned policy.
const prefix = "client-v1:";
function parse(row: Row): Grant {
  if (!row.scope.startsWith(prefix)) throw Error("Invalid agent");
  return JSON.parse(row.scope.slice(prefix.length));
}
export function availableRooms(db: Database, account: string): Room[] {
  return db
    .query(
      `SELECT chat_id AS id,name,kind,unread,last_message_time AS latest FROM chats c
    WHERE account_id=? AND NOT EXISTS (SELECT 1 FROM hidden_items h WHERE h.account_id=c.account_id
      AND h.scope='chat' AND h.item_id=c.chat_id) ORDER BY last_message_time DESC,chat_id`,
    )
    .all(account) as Room[];
}
export function resolveClient(db: Database, account: string, row: Row) {
  const policy = parse(row);
  const allow = new Set(policy.include),
    deny = new Set(policy.exclude);
  const rooms = availableRooms(db, account).filter(
    (r) =>
      !deny.has(r.id) &&
      (allow.has(r.id) || (policy.dm && r.kind === "dm") || (policy.group && r.kind === "group")),
  );
  return { rooms, scope: policy.scope, digest: row.digest };
}

// Return labels only to the desktop. Never expose another owner's digest to a tool.
export function roomClients(db: Database, account: string, id: string, kind: string) {
  const rows = db
    .query("SELECT digest,scope FROM agent_grants WHERE account_id=? AND scope GLOB 'client-v1:*'")
    .all(account) as Row[];
  const result = new Map<string, string>();
  for (const row of rows) {
    const p = parse(row);
    if (
      !p.exclude.includes(id) &&
      (p.include.includes(id) || (p.dm && kind === "dm") || (p.group && kind === "group"))
    )
      result.set(row.digest, p.name);
  }
  return result;
}

export function manageClients(db: Database, account: string, method: string, p: Record<string, unknown>) {
  const rows = db
    .query("SELECT chat_id,scope FROM agent_grants WHERE account_id=? AND scope GLOB 'client-v1:*'")
    .all(account) as Row[];
  const clients = rows.map(parse);
  const rooms = availableRooms(db, account);
  const profile = createHash("sha256").update(account).digest("hex");
  if (method === "clients.list") {
    const visible = new Set(rooms.map((r) => r.id));
    return {
      profile,
      rooms,
      clients: clients.map((c) => ({
        ...c,
        include: c.include.filter((id) => visible.has(id)),
        exclude: c.exclude.filter((id) => visible.has(id)),
      })),
    };
  }
  if (p.profile !== profile) throw Error("Refresh account");
  const current = clients.find((c) => c.id === p.id);
  if (method !== "clients.create" && (!current || current.revision !== p.revision)) throw Error("Refresh agent");
  if (method === "clients.revoke") {
    db.query("DELETE FROM agent_grants WHERE account_id=? AND chat_id=?").run(account, current!.id);
    return { revoked: true };
  }
  if (method === "clients.rotate") {
    const token = randomBytes(32).toString("hex");
    db.query("UPDATE agent_grants SET digest=?,scope=? WHERE account_id=? AND chat_id=?").run(
      createHash("sha256").update(token).digest("hex"),
      prefix + JSON.stringify({ ...current, revision: randomUUID() }),
      account,
      current!.id,
    );
    return { token };
  }
  const creating = method === "clients.create";
  if (!creating && method !== "clients.update") throw Error("Invalid operation");
  const name = typeof p.name === "string" ? p.name.trim() : "";
  if (
    !name ||
    name.length > 48 ||
    /[\p{Cc}\p{Cf}]/u.test(name) ||
    clients.some((c) => c.name.toLowerCase() === name.toLowerCase() && (creating || c.id !== current?.id)) ||
    (p.scope !== "read" && p.scope !== "draft") ||
    typeof p.dm !== "boolean" ||
    typeof p.group !== "boolean"
  )
    throw Error("Invalid agent settings");
  const known = new Set(rooms.map((r) => r.id));
  function ids(key: "include" | "exclude") {
    const values = p[key];
    if (!Array.isArray(values) || values.some((id) => typeof id !== "string" || !known.has(id)))
      throw Error("Refresh rooms");
    // Hidden exclusions survive unrelated policy edits. Do not add hidden chats.
    const retained = creating ? [] : current![key].filter((id) => !known.has(id));
    return [...new Set([...values, ...retained])];
  }
  const policy: Grant = {
    id: creating ? "client:" + randomUUID() : current!.id,
    name,
    scope: p.scope,
    dm: p.dm,
    group: p.group,
    include: ids("include"),
    exclude: ids("exclude"),
    revision: randomUUID(),
  };
  const excluded = new Set(policy.exclude);
  if (policy.include.some((id) => excluded.has(id))) throw Error("Conflicting scope");
  const scope = prefix + JSON.stringify(policy);
  if (creating) {
    const token = randomBytes(32).toString("hex");
    db.query("INSERT INTO agent_grants VALUES (?,?,?,?)").run(
      account,
      policy.id,
      createHash("sha256").update(token).digest("hex"),
      scope,
    );
    return { token };
  }
  db.query("UPDATE agent_grants SET scope=? WHERE account_id=? AND chat_id=?").run(scope, account, current!.id);
  return { updated: true };
}
