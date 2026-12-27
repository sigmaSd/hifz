// Each chat answered in its own riwaya, whatever the reader shows: its tools read that mushaf and give its verse
// numbers, so what a chat says of 2:255 stays true to the chat. acp-chat's server has one setup for all its chats
// (its tools, its instructions): so there's one server a riwaya, made when a chat of it is first opened, all on
// the same saved chats, and every request goes to the chat's own (src/server/hifz.ts).

import type { ChatServer, Store } from "@sigmasd/acp-chat";
import { chatRiwaya, type Riwaya } from "../riwayat.ts";

/** A chat's id in its routes: sessions/<id>/…, chats/<id>/… */
const ONE = /^\/chat\/(?:sessions|chats)\/([0-9a-f-]{36})(?:\/|$)/;

export type Chats = { handle(request: Request): Promise<Response | null>; close(): void };

export function chatsByRiwaya(options: {
  /** The riwaya read now: a new chat's, and that of what isn't one chat's (the agents, dictation). */
  current: Riwaya;
  /** Whether a riwaya's mushaf is here. */
  ready(riwaya: Riwaya): boolean;
  /** A riwaya's server, on the saved chats. */
  server(riwaya: Riwaya): ChatServer;
  store: Store;
}): Chats {
  const { current, store } = options;
  const servers = new Map<string, ChatServer>([[current.id, options.server(current)]]);
  const own = servers.get(current.id)!;
  const of = (riwaya: Riwaya): ChatServer => {
    let server = servers.get(riwaya.id);
    if (!server) servers.set(riwaya.id, (server = options.server(riwaya)));
    return server;
  };

  /** The riwaya of the chat a request is about; undefined when it isn't about one. */
  async function riwayaFor(request: Request, path: string): Promise<Riwaya | undefined> {
    if (path === "/chat/sessions" && request.method === "POST") {
      const body = (await request
        .clone()
        .json()
        .catch(() => null)) as { about?: { key?: string } } | null;
      return chatRiwaya(body?.about?.key);
    }
    const id = ONE.exec(path)?.[1];
    if (!id) return undefined;
    // one just begun isn't saved yet: the server it's in knows it
    for (const server of servers.values()) {
      const about = server.about(id);
      if (about) return chatRiwaya(about.key);
    }
    return chatRiwaya(store.get(id)?.about?.key);
  }

  return {
    async handle(request) {
      const { pathname } = new URL(request.url);
      const others = [...servers.values()].filter((server) => server !== own);
      // the list says which chats are answering, and the pinned ones' order is kept in the open ones too: all are told
      if (pathname === "/chat/chats" && request.method === "GET" && others.length > 0) {
        const answers = await Promise.all([own, ...others].map((server) => server.handle(request.clone())));
        const [mine, ...theirs] = await Promise.all(
          answers.map((answer) => answer!.json() as Promise<{ chats: { id: string; answering: boolean }[] }>),
        );
        const answering = new Set(
          theirs.flatMap(({ chats }) => chats.filter((c) => c.answering).map((c) => c.id)),
        );
        return Response.json(
          { chats: mine.chats.map((c) => (answering.has(c.id) ? { ...c, answering: true } : c)) },
          { headers: { "cache-control": "no-store" } },
        );
      }
      if (pathname === "/chat/chats/order") for (const server of others) await server.handle(request.clone());

      const riwaya = (await riwayaFor(request, pathname)) ?? current;
      // to be read, a chat needs no tools; to go on, its own mushaf's, never another's numbers
      if (!options.ready(riwaya)) {
        if (!pathname.startsWith("/chat/sessions")) return own.handle(request);
        const error = `This chat is about ${riwaya.name.en}'s mushaf, which isn't here: choose it once in the settings to go on with it.`;
        return Response.json({ error }, { status: 409 });
      }
      return of(riwaya).handle(request);
    },
    close() {
      for (const server of servers.values()) server.close();
    },
  };
}
