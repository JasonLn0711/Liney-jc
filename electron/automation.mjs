import { createServer } from "node:net";
import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { join } from "node:path";

// The only engine route exposed to automation. Never dispatch a client-supplied RPC name.
export function serveAutomation(dir, dispatch) {
  const path = join(dir, "agent.sock");
  const info = lstatSync(dir);
  if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o077)
    throw new Error("Private directory required");
  if (lstatSync(path, { throwIfNoEntry: false })?.isSocket()) unlinkSync(path);
  const server = createServer((socket) => {
    socket.on("error", () => socket.destroy());
    const deadline = setTimeout(() => socket.destroy(), 10000);
    socket.once("close", () => clearTimeout(deadline));
    socket.setEncoding("utf8");
    let input = "";
    socket.on("data", async (chunk) => {
      input += chunk;
      if (input.length > 32768) return socket.destroy();
      if (!input.includes("\n")) return;
      socket.pause();
      socket.removeAllListeners("data");
      let dispatched=false;
      try {
        if (input.indexOf("\n") !== input.length-1) throw Error();
        const request=JSON.parse(input);
        dispatched=true;
        const result = await dispatch(request);
        socket.end(JSON.stringify({ ok: true, version: 1, result }) + "\n");
      } catch (error) {
        const outcome = !dispatched || error?.code === "JC_REJECTED" ? "rejected" : "unknown";
        socket.end(JSON.stringify({ok:false,version:1,error:"Request denied or unavailable",outcome})+"\n");
      }
    });
  });
  server.maxConnections = 8;
  server.on("error", () => console.warn("Liney local automation unavailable"));
  server.listen(path, () => chmodSync(path, 0o600));
  return server;
}
