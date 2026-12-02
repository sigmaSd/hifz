// The local server's guard: only its own address, only a browser that opened the printed address, only the
// page's own posts; and the page's files, nothing outside them.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vite-plus/test";
import type { Library } from "../src/library.ts";
import { site } from "../src/server/site.ts";

const folder = mkdtempSync(join(tmpdir(), "hifz-site-"));
mkdirSync(join(folder, "page"));
writeFileSync(join(folder, "page", "index.html"), "<p>hifz</p>");
writeFileSync(join(folder, "secret.txt"), "not served");
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const token = "a".repeat(48);
const handler = site({
  folder: join(folder, "page"),
  token,
  port: 8787,
  chat: async (request) => (new URL(request.url).pathname.startsWith("/chat/") ? new Response("chat") : null),
});
const get = (path: string, headers: Record<string, string> = {}, init: RequestInit = {}) =>
  handler(
    new Request(`http://127.0.0.1:8787${path}`, {
      ...init,
      headers: { host: "127.0.0.1:8787", cookie: `hifz-token=${token}`, ...headers },
    }),
  );

test("site: the printed address sets the cookie; without it nothing is served", async () => {
  const opened = await get("/?token=" + token, { cookie: "" });
  expect(opened.status).toBe(303);
  expect(opened.headers.get("location")).toBe("/");
  expect(opened.headers.get("set-cookie")).toContain("HttpOnly; SameSite=Strict");
  expect((await get("/?token=wrong", { cookie: "" })).status).toBe(403);
  expect((await get("/", { cookie: "" })).status).toBe(403);
  expect((await get("/chat/agents", { cookie: "hifz-token=wrong" })).status).toBe(403);
});

test("site: only its own address, and only the page's own posts", async () => {
  expect((await get("/", { host: "evil.example:8787" })).status).toBe(403);
  const post = (origin: string) =>
    get("/chat/sessions", { origin, "content-type": "application/json" }, { method: "POST", body: "{}" });
  expect((await post("http://evil.example")).status).toBe(403);
  expect(await (await post("http://127.0.0.1:8787")).text()).toBe("chat");
});

test("site: the page's files, with its headers, and nothing outside them", async () => {
  const page = await get("/");
  expect(await page.text()).toBe("<p>hifz</p>");
  expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  // audio from the recitations' CDN, and nowhere else
  expect(page.headers.get("content-security-policy")).toContain("media-src 'self' https://cdn.mp3quran.net;");
  expect((await get("/../secret.txt")).status).toBe(404);
  expect((await get("/%2e%2e/secret.txt")).status).toBe(404);
  expect((await get("/..%2fsecret.txt")).status).toBe(404);
  expect((await get("/missing.js")).status).toBe(404);
});

test("site: the library's routes when it's set up, 503 when it isn't, behind the same guard", async () => {
  let library: Library | null = {
    shelves: () => [{ name: "التفسير", books: 1 }],
    books: () => [],
    book: (id) => (id === 7 ? { id, title: "كتاب", author: "مؤلف", category: "التفسير", pages: [] } : null),
    page: () => null,
    passage: () => null,
    search: () => [],
  };
  const withLibrary = site({
    folder: join(folder, "page"),
    token,
    port: 8787,
    chat: async () => null,
    library: () => library,
  });
  const read = (path: string, cookie = `hifz-token=${token}`) =>
    withLibrary(new Request(`http://127.0.0.1:8787${path}`, { headers: { host: "127.0.0.1:8787", cookie } }));
  const shelves = await read("/library/shelves");
  expect(shelves.headers.get("content-type")).toBe("application/json");
  expect(shelves.headers.get("content-security-policy")).toContain("default-src 'self'");
  expect(await shelves.json()).toEqual([{ name: "التفسير", books: 1 }]);
  expect((await read("/library/book/7")).status).toBe(200);
  expect((await read("/library/book/8")).status).toBe(404);
  expect((await read("/library/shelves", "")).status).toBe(403);
  // the library taken out of local/config.json: not a missing book
  library = null;
  expect((await read("/library/shelves")).status).toBe(503);
  expect((await get("/library/shelves")).status).toBe(503);
});
