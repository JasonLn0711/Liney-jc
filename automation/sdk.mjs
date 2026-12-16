import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { lstatSync } from "node:fs";

export class Liney {
  static connect({
    dir = process.env.LINEY_DIR ||
      join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "liney-jc-preview"),
    token = process.env.LINEY_TOKEN,
  } = {}) {
    const tokens = token?.split(",").filter(Boolean);
    if (!tokens?.length) throw new Error("Set LINEY_TOKEN for authorized rooms");
    const info = lstatSync(dir);
    const path = join(dir, "agent.sock");
    const file = lstatSync(path);
    if (
      !info.isDirectory() ||
      !file.isSocket() ||
      [info, file].some((s) => s.uid !== process.getuid() || s.mode & 0o077)
    )
      throw new Error("Private socket required");
    function request(method, params = {}) {
      return new Promise((resolve, reject) => {
        const payload = JSON.stringify({ version: 1, method, params, tokens }) + "\n";
        const socket = connect(path);
        let response = "";
        socket.setTimeout(12000, () => socket.destroy(new Error("Liney timed out")));
        socket.setEncoding("utf8");
        socket.on("error", reject);
        socket.on("connect", () => socket.write(payload));
        socket.on("data", (chunk) => {
          response += chunk;
          if (response.length > 8 * 1024 * 1024) socket.destroy(new Error("Response too large"));
        });
        socket.on("end", () => {
          try {
            const packet = JSON.parse(response);
            if (packet.version !== 1 || packet.ok !== true) throw new Error("Denied");
            resolve(packet.result);
          } catch {
            reject(new Error("Check access, parameters and the current draft revision"));
          }
        });
      });
    }
    const group = (name, actions) =>
      Object.fromEntries(actions.map((action) => [action, (p) => request(name + "." + action, p)]));
    return {
      chats: group("chats", ["list"]),
      messages: group("messages", ["list", "search"]),
      drafts: group("drafts", ["list", "show", "create", "update", "discard"]),
    };
  }
}
