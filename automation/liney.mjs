#!/usr/bin/env node
import { parseArgs } from "node:util";
import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";
import { Liney, LineyError, inspectProfile } from "./sdk.mjs";

import {operations, parameters, help} from "./contract.mjs";

const manifest = JSON.parse(readFileSync(new URL("./package.json", import.meta.url)));
const tools = operations.map(op=>op.tool);
const byTool = new Map(operations.map(op=>[op.tool.name,op]));
let pendingWrite=false;
async function call(name, p) {
  const op=byTool.get(name);
  if(!op)throw new LineyError("INVALID_INPUT");
  try { p=parameters(op.method,p); }
  catch { throw new LineyError("INVALID_INPUT"); }
  const [group,action] = op.method.split(".");
  try {
    return await Liney.connect({onWrite:()=>{pendingWrite=true}})[group][action](p);
  } finally { pendingWrite=false; }
}

async function mcp() {
  let started = false;
  for await (const line of createInterface({ input: process.stdin })) {
    let id = null;
    try {
      const msg = JSON.parse(line);
      id = msg.id ?? null;
      if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") throw -32600;
      if (msg.method === "notifications/initialized") {
        started = true;
        continue;
      }
      if (id === null) continue;
      let result;
      if (msg.method === "initialize")
        result = {
          protocolVersion: ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"].includes(
            msg.params?.protocolVersion,
          )
            ? msg.params.protocolVersion
            : "2025-11-25",
          capabilities: { tools: {} },
          serverInfo: { name: "liney-jc", version: manifest.version },
        };
      else if (msg.method === "ping") result = {};
      else if (!started) throw -32600;
      else if (msg.method === "tools/list") result = { tools };
      else if (msg.method === "tools/call") {
        const op=byTool.get(msg.params?.name);
        if(!msg.params || typeof msg.params.name!=="string")throw -32602;
        try {
          const data = await call(msg.params.name, msg.params.arguments === undefined ? {} : msg.params.arguments);
          result = { content: [{ type: "text", text: JSON.stringify(data) }] };
        } catch (error) {
          const code = error instanceof LineyError ? error.code : "UNAVAILABLE";
          const message = op?.writing && ["OUTCOME_UNKNOWN","UNAVAILABLE"].includes(code)
            ? "Check the desktop draft before retrying. Do not repeat an unconfirmed write."
            : code==="UNAVAILABLE" ? "Check access and parameters." : new LineyError(code).message;
          result = {
            isError: true,
            content: [{ type: "text", text: code+" "+message }],
          };
        }
      } else throw -32601;
      console.log(JSON.stringify({ jsonrpc: "2.0", id, result }));
    } catch (e) {
      console.log(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: { code: typeof e === "number" ? e : -32700, message: "Invalid request" },
        }),
      );
    }
  }
}
async function cli() {
  const {
    values: v,
    positionals: [group, action, arg, ...extra],
  } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(
      ["chat", "before", "reply-to", "text", "revision", "limit", "unread", "stdin", "json", "help", "version", "error-json", "no-progress"].map((k) => [
        k,
        { type: ["unread", "stdin", "json", "help", "version", "error-json", "no-progress"].includes(k) ? "boolean" : "string" },
      ]),
    ),
  });
  if (v.version || group === "doctor") {
    const version = {jc:manifest.jc, build:manifest.build, sdk:manifest.version, api:1, arch:process.arch};
    if (v.version) return console.log(v.json ? JSON.stringify(version) :
      `Liney JC v${version.jc} (${version.build}) · ${version.arch} · SDK ${version.sdk} · API v1`);
    if (action || Object.keys(v).some(k => !["json","error-json","no-progress"].includes(k)))
      throw new LineyError("INVALID_INPUT");
    const socket = inspectProfile();
    const node = Number(process.versions.node.split(".")[0]) >= 22 ? "ok" : "unsupported";
    const checks = {install:"ok", node, socket, connection:"not_checked", grant:"not_checked"};
    const next = node !== "ok" ? "UPDATE_NODE" : socket === "missing" ? "OPEN_PREVIEW" :
      socket === "unsafe" ? "CHECK_PERMISSIONS" : "RUN_STATUS";
    if (next !== "RUN_STATUS") process.exitCode = next === "OPEN_PREVIEW" ? 4 : 3;
    return console.log(v.json || !process.stdout.isTTY ? JSON.stringify({schema:1,version,checks,next}) :
      [`Liney JC v${version.jc} · ${version.arch}`, ...Object.entries(checks).map(([k,x]) => k+"  "+x), "Next  "+next].join("\n"));
  }
  if (v.help || !group)
    return console.log(help+"\nliney --version | doctor [--json] | status | mcp | --error-json   •   JSON by default. Use LINEY_DIR and LINEY_TOKEN. Prefer stdin over --text.\nDesktop pairing only · events watch --jsonl | attachments receive --stdout (pipe only). No LINEY_TOKEN required.");
  if (["status","mcp"].includes(group) && (action || Object.keys(v).some(k => !["json","error-json","no-progress"].includes(k))))
    throw new LineyError("INVALID_INPUT");
  if (group === "mcp") return mcp();
  if (group === "status")
    return console.log(
      JSON.stringify({ version: 1, authorizedRooms: (await Liney.connect().chats.list()).length }),
    );
  if (extra.length || (v.stdin && v.text !== undefined)) throw new LineyError("INVALID_INPUT");
  const p = {
    chatId: v.chat,
    before: v.before,
    replyTo: v["reply-to"],
    text: v.stdin ? readFileSync(0, "utf8") : v.text,
    limit: v.limit === undefined ? undefined : Number(v.limit),
    revision: v.revision === undefined ? undefined : Number(v.revision),
    unreadOnly: v.unread,
    [action === "search" ? "query" : "id"]: arg,
  };
  for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];
  console.log(JSON.stringify(await call("liney_" + group + "_" + action, p)));
}
const codes = {UNAVAILABLE:1, INVALID_INPUT:2, LOCAL_SETUP:3, NOT_CONNECTED:4, OUTCOME_UNKNOWN:5};
const structured = process.argv.slice(2).includes("--error-json");
function report(code) {
  const message = new LineyError(code).message;
  console.error(structured ? JSON.stringify({code,message}) : "Liney unavailable. " + message);
  process.exitCode = structured ? codes[code] : 1;
}
if (["events","attachments"].includes(process.argv[2])) {
  try {
    const {sessionCli} = await import("./session-cli.mjs");
    await sessionCli(process.argv.slice(2));
  } catch { report("UNAVAILABLE"); }
} else {
process.once("SIGINT", () => {
  if (pendingWrite) report("OUTCOME_UNKNOWN");
  process.exit(130);
});
cli().catch(error => report(error instanceof LineyError ? error.code :
  error.code?.startsWith("ERR_PARSE_ARGS") ? "INVALID_INPUT" : "UNAVAILABLE"));
}
