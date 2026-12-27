// Each chat goes to its own riwaya's companion (src/server/chats.ts).

import type { ChatServer, Store } from "@sigmasd/acp-chat";
import { expect, test } from "vite-plus/test";
import { chatKey, riwayaOf, type Riwaya } from "../src/riwayat.ts";
import { chatsByRiwaya } from "../src/server/chats.ts";

const qalun = riwayaOf("qalun")!;
const hafs = riwayaOf("hafs")!;
const OLD = "11111111-1111-4111-8111-111111111111"; // saved, about Hafs
const NEW = "22222222-2222-4222-8222-222222222222"; // just begun about Hafs, not saved yet
const OWN = "33333333-3333-4333-8333-333333333333"; // saved, about Qalun

/** The chats while Qalun is read, with servers that only say who was asked what. */
function chats(ready = [qalun, hafs]) {
  const asked: string[] = [];
  const closed: string[] = [];
  const saved: Record<string, Riwaya> = { [OLD]: hafs, [OWN]: qalun };
  const about = (riwaya: Riwaya) => ({ key: chatKey(riwaya), label: "" });
  const all = chatsByRiwaya({
    current: qalun,
    ready: (riwaya) => ready.includes(riwaya),
    server: (riwaya) =>
      ({
        async handle(request: Request) {
          const { pathname } = new URL(request.url);
          asked.push(`${riwaya.id} ${request.method} ${pathname}`);
          if (pathname === "/chat/chats")
            return Response.json({
              chats: [OLD, OWN].map((id) => ({ id, answering: id === OLD && riwaya === hafs })),
            });
          return Response.json({ body: request.body ? await request.json() : null });
        },
        about: (id: string) => (id === NEW && riwaya === hafs ? about(hafs) : undefined),
        close: () => closed.push(riwaya.id),
      }) as unknown as ChatServer,
    store: { get: (id: string) => (saved[id] ? { about: about(saved[id]) } : null) } as unknown as Store,
  });
  const ask = async (method: string, path: string, body?: unknown) => {
    asked.length = 0;
    const answer = await all.handle(
      new Request(`http://127.0.0.1/chat/${path}`, {
        method,
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return { status: answer!.status, body: await answer!.json(), asked: [...asked] };
  };
  return { all, ask, closed };
}

test("chats: one is begun, gone on with and kept by its own riwaya's companion", async () => {
  const { all, ask, closed } = chats();
  const begin = { agent: "claude", about: { key: chatKey(hafs), label: "" } };
  const begun = await ask("POST", "sessions", begin);
  expect(begun.asked).toEqual(["hafs POST /chat/sessions"]);
  expect(begun.body.body).toEqual(begin); // read to know whose it is, and still whole
  expect((await ask("POST", "sessions", { about: { key: chatKey(qalun) } })).asked[0]).toMatch(/^qalun/);
  expect((await ask("POST", `sessions/${OLD}/open`)).asked[0]).toMatch(/^hafs/);
  expect((await ask("POST", `sessions/${NEW}/messages`, { text: "?" })).asked[0]).toMatch(/^hafs/);
  expect((await ask("DELETE", `chats/${OLD}`)).asked[0]).toMatch(/^hafs/);
  expect((await ask("POST", `sessions/${OWN}/open`)).asked[0]).toMatch(/^qalun/);
  // what isn't one chat's is the riwaya's read
  expect((await ask("GET", "agents")).asked).toEqual(["qalun GET /chat/agents"]);
  all.close();
  expect(closed.sort()).toEqual(["hafs", "qalun"]);
});

test("chats: the list says which are answering, whoever answers", async () => {
  const { ask } = chats();
  expect((await ask("GET", "chats?about=hifz")).asked).toHaveLength(1);
  await ask("POST", `sessions/${OLD}/open`);
  const { body } = await ask("GET", "chats");
  expect(body.chats).toEqual([
    { id: OLD, answering: true },
    { id: OWN, answering: false },
  ]);
});

test("chats: one whose mushaf isn't here is read, not gone on with in another's numbers", async () => {
  const { ask } = chats([qalun]);
  expect((await ask("GET", `chats/${OLD}`)).asked[0]).toMatch(/^qalun/);
  const open = await ask("POST", `sessions/${OLD}/open`);
  expect(open).toMatchObject({ status: 409, asked: [] });
  expect(open.body.error).toContain(hafs.name.en);
});
