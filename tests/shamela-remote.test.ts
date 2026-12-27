// The library's tools on the phone (app/shamela-tools.ts, SHAMELA_REMOTE): listed though the computer with the
// books is off when the chat starts, saying so, and working once it's back; and Hifz open there without any books.

import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, test } from "vite-plus/test";
import { SHAMELA_TOOLS } from "../src/server/setup.ts";

const script = fileURLToPath(new URL("../app/shamela-tools.ts", import.meta.url));

test("shamela tools: the computer off as the chat starts, then back", async () => {
  // a port that was free a moment ago: nothing answers there yet
  let has = false; // Hifz open there, without a library
  const books = createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    if (!has) response.statusCode = request.url === "/tools" ? 503 : 404;
    response.end(JSON.stringify({ text: "التفسير" }));
  });
  const listen = (port: number) =>
    new Promise<number>((done) =>
      books.listen(port, "127.0.0.1", () => done((books.address() as AddressInfo).port)),
    );
  const port = await listen(0);
  await new Promise((done) => books.close(done));

  const child = spawn(process.execPath, [script], {
    env: { ...process.env, SHAMELA_DATA: "", SHAMELA_REMOTE: `http://127.0.0.1:${port}` },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const waiting = new Map<number, (result: unknown) => void>();
  createInterface({ input: child.stdout }).on("line", (line) => {
    const { id, result } = JSON.parse(line) as { id: number; result: unknown };
    waiting.get(id)?.(result);
  });
  let last = 0;
  const call = (method: string, params: unknown) =>
    new Promise<unknown>((done) => {
      waiting.set(++last, done);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: last, method, params })}\n`);
    });
  try {
    await call("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    const { tools } = (await call("tools/list", {})) as { tools: { name: string }[] };
    expect(tools.map((tool) => tool.name)).toEqual(SHAMELA_TOOLS);
    const off = await call("tools/call", { name: "list_categories", arguments: {} });
    expect(JSON.stringify(off)).toContain("out of reach");
    await listen(port);
    const none = JSON.stringify(await call("tools/call", { name: "list_categories", arguments: {} }));
    expect(none).toContain("no classical library");
    expect(none).not.toContain("out of reach");
    has = true;
    const back = await call("tools/call", { name: "list_categories", arguments: {} });
    expect(JSON.stringify(back)).toContain("التفسير");
  } finally {
    child.kill();
    books.closeAllConnections();
    books.close();
  }
});
