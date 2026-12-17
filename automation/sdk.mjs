import { operation, operations, parameters, resultFor } from "./contract.mjs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join, isAbsolute } from "node:path";
import { lstatSync } from "node:fs";

export class LineyError extends Error {
  constructor(code) {
    super({
      LOCAL_SETUP: "Check the private profile and LINEY_TOKEN.",
      NOT_CONNECTED: "Open Liney JC Preview and check the profile.",
      OUTCOME_UNKNOWN: "Check the desktop draft before retrying.",
      INVALID_INPUT: "Check parameters and input size.",
      UNAVAILABLE: "Check access, parameters and the current draft revision.",
    }[code]);
    this.code = code;
  }
}

function profile() {
  return process.env.LINEY_DIR ||
    join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "liney-jc-preview");
}

export function inspectProfile(dir = profile()) {
  if (!isAbsolute(dir)) return "unsafe";
  try {
    for (const [file, type] of [[dir, "isDirectory"], [join(dir, "agent.sock"), "isSocket"]]) {
      const stat = lstatSync(file);
      if (!stat[type]() || stat.uid !== process.getuid() || (stat.mode & 0o077)) return "unsafe";
    }
    return "ok";
  } catch (error) {
    return error.code === "ENOENT" ? "missing" : "unsafe";
  }
}

export class Liney {
  static connect({dir = profile(), token = process.env.LINEY_TOKEN, onWrite} = {}) {
    const tokens = token?.split(",").filter(Boolean);
    if (!tokens?.length || tokens.length > 64 || tokens.some(t => !/^[a-f0-9]{64}$/.test(t)))
      throw new LineyError("LOCAL_SETUP");
    function check() {
      const state = inspectProfile(dir);
      if (state !== "ok") throw new LineyError(state === "missing" ? "NOT_CONNECTED" : "LOCAL_SETUP");
    }
    check();
    function request(method, params = {}) {
      return new Promise((resolve, reject) => {
        check();
        // Allow passing a returned Draft as a revision reference without forwarding its body.
        if (method === "drafts.update" || method === "drafts.discard") {
          params = {...params};
          delete params.replyTo;
          if (method === "drafts.discard") delete params.text;
        }
        try {
          // Optional properties explicitly set to undefined were omitted by v1 JSON serialization.
          if(params && typeof params==="object" && !Array.isArray(params))
            params=Object.fromEntries(Object.entries(params).filter(([,v])=>v!==undefined));
          params = parameters(method,params);
        } catch { throw new LineyError("INVALID_INPUT"); }
        const payload = JSON.stringify({version:1, method, params, tokens}) + "\n";
        if (payload.length > 32768) throw new LineyError("INVALID_INPUT");
        const {writing} = operation(method);
        const socket = connect(join(dir, "agent.sock"));
        let response = "", sent = false;
        const fail = () => {
          reject(new LineyError(sent ? (writing ? "OUTCOME_UNKNOWN" : "UNAVAILABLE") : "NOT_CONNECTED"));
          socket.destroy();
        };
        const deadline = setTimeout(fail, 12000);
        socket.once("close", () => clearTimeout(deadline));
        socket.once("error", fail);
        socket.setEncoding("utf8");
        socket.once("connect", () => {
          if(socket.destroyed)return fail();
          try {
            if(writing) onWrite?.();
            sent = true;
            socket.write(payload);
          } catch { fail(); }
        });
        socket.on("data", chunk => {
          response += chunk;
          if (response.length > 8 * 1024 * 1024) fail();
        });
        socket.once("end", () => {
          try {
            const packet = JSON.parse(response);
            if (packet.version !== 1) return fail();
            if (packet.ok === false) {
              if(writing && packet.outcome === "unknown") return fail();
              return reject(new LineyError("UNAVAILABLE"));
            }
            if (packet.ok !== true || !Object.hasOwn(packet, "result")) return fail();
            resolve(resultFor(method,packet.result));
          } catch { fail(); }
        });
      });
    }
    const api = {};
    for (const {method} of operations) {
      const [group,action]=method.split(".");
      (api[group]??={})[action]=p=>request(method,p);
    }
    return api;
  }
}
