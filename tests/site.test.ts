// The local server's guard: only its own address, only a browser that opened the printed address, only the
// page's own posts; and the page's files, nothing outside them.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test, vi } from "vite-plus/test";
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

test("site: the desktop app's data folder after the page, fetched on demand; its update routes", async () => {
  const more = join(folder, "more");
  mkdirSync(join(more, "quran"), { recursive: true });
  writeFileSync(join(more, "quran", "quran.json"), "{}");
  writeFileSync(join(folder, "page", "shared.txt"), "the page's");
  writeFileSync(join(more, "shared.txt"), "the data's");
  const asked: string[] = [];
  const calls: string[] = [];
  const desktop = site({
    folder: join(folder, "page"),
    more,
    token,
    port: 8787,
    chat: async () => null,
    async prepare(path) {
      asked.push(path);
      if (path === "/recitations/x.json") {
        mkdirSync(join(more, "recitations"), { recursive: true });
        writeFileSync(join(more, "recitations", "x.json"), "[1]");
      }
    },
    desktop: {
      version: "1.2.3",
      update: () => ({ ready: "1.3.0" }),
      install: () => calls.push("install"),
      download: () => calls.push("download"),
    },
  });
  const ask = (path: string, init: RequestInit = {}) =>
    desktop(
      new Request(`http://127.0.0.1:8787${path}`, {
        ...init,
        headers: { host: "127.0.0.1:8787", cookie: `hifz-token=${token}`, origin: "http://127.0.0.1:8787" },
      }),
    );
  expect(await (await ask("/quran/quran.json")).text()).toBe("{}");
  expect(await (await ask("/shared.txt")).text()).toBe("the page's");
  expect(await (await ask("/recitations/x.json")).text()).toBe("[1]");
  expect(asked).toContain("/recitations/x.json");
  expect((await ask("/../secret.txt")).status).toBe(404);
  expect(await (await ask("/desktop/update")).json()).toEqual({ version: "1.2.3", ready: "1.3.0" });
  expect((await ask("/desktop/update/install", { method: "POST" })).status).toBe(204);
  expect((await ask("/desktop/update/download", { method: "POST" })).status).toBe(204);
  expect(calls).toEqual(["install", "download"]);
  // in a browser, no such routes
  expect((await get("/desktop/update")).status).toBe(404);
});

test("site: the reader's own mushaf styles, listed and served from their folder, nothing outside it", async () => {
  const themes = join(folder, "themes");
  mkdirSync(join(themes, "inside"), { recursive: true });
  writeFileSync(join(themes, "Mine.css"), ".page { color: red }");
  writeFileSync(join(themes, "frame.svg"), "<svg/>");
  writeFileSync(join(themes, "notes.txt"), "not a style");
  const shown: string[] = [];
  const withThemes = (desktop: boolean) =>
    site({
      folder: join(folder, "page"),
      token,
      port: 8787,
      chat: async () => null,
      themes,
      ...(desktop
        ? {
            desktop: {
              version: "1",
              update: () => ({}),
              install() {},
              download() {},
              showFolder: (path: string) => shown.push(path),
            },
          }
        : {}),
    });
  const ask = (handler: ReturnType<typeof site>, path: string, init: RequestInit = {}) =>
    handler(
      new Request(`http://127.0.0.1:8787${path}`, {
        ...init,
        headers: { host: "127.0.0.1:8787", cookie: `hifz-token=${token}`, origin: "http://127.0.0.1:8787" },
      }),
    );
  const browser = withThemes(false);
  expect(await (await ask(browser, "/user-themes/")).json()).toEqual({
    folder: themes,
    themes: ["Mine"],
    canShow: false,
  });
  const style = await ask(browser, "/user-themes/Mine.css");
  expect(await style.text()).toBe(".page { color: red }");
  expect(style.headers.get("content-type")).toBe("text/css; charset=utf-8");
  expect((await ask(browser, "/user-themes/frame.svg")).headers.get("content-type")).toBe("image/svg+xml");
  expect((await ask(browser, "/user-themes/../secret.txt")).status).toBe(404);
  expect((await ask(browser, "/user-themes/%2e%2e/secret.txt")).status).toBe(404);
  expect((await ask(browser, "/user-themes/..%2fsecret.txt")).status).toBe(404);
  // without the cookie, nothing
  expect(
    (
      await browser(
        new Request("http://127.0.0.1:8787/user-themes/", { headers: { host: "127.0.0.1:8787" } }),
      )
    ).status,
  ).toBe(403);
  // the desktop app shows the folder, and only that one
  const app = withThemes(true);
  expect((await (await ask(app, "/user-themes/")).json()).canShow).toBe(true);
  expect((await ask(app, "/desktop/themes/show", { method: "POST" })).status).toBe(204);
  expect(shown).toEqual([themes]);
  // with no folder: no styles of one's own
  expect(await (await get("/user-themes/")).json()).toEqual({ folder: null, themes: [], canShow: false });
});

test("site: the riwaya read, and another chosen", async () => {
  let current = "qalun";
  const chosen: string[] = [];
  const withRiwayat = site({
    folder: join(folder, "page"),
    token,
    port: 8787,
    chat: async () => null,
    riwayat: {
      state: () => ({ current, ready: ["qalun"], canFetch: true }),
      async choose(id) {
        if (id === "warsh") throw new Error("No riwaya warsh");
        chosen.push(id);
        current = id;
      },
    },
  });
  const ask = (init: RequestInit = {}) =>
    withRiwayat(
      new Request("http://127.0.0.1:8787/riwaya", {
        ...init,
        headers: { host: "127.0.0.1:8787", cookie: `hifz-token=${token}`, origin: "http://127.0.0.1:8787" },
      }),
    );
  expect(await (await ask()).json()).toEqual({ current: "qalun", ready: ["qalun"], canFetch: true });
  const post = (body: unknown) => ask({ method: "POST", body: JSON.stringify(body) });
  expect(await (await post({ id: "hafs" })).json()).toMatchObject({ current: "hafs" });
  expect(chosen).toEqual(["hafs"]);
  const refused = await post({ id: "warsh" });
  expect(refused.status).toBe(502);
  expect(await refused.json()).toEqual({ error: "No riwaya warsh" });
  expect((await post({})).status).toBe(400);
});

test("site: the Android app's books from another computer, kept once Hifz there shares a library", async () => {
  let computer: string | null = "http://pc";
  let books: string | null = null;
  const phone = site({
    folder: join(folder, "page"),
    token,
    port: 8787,
    chat: async () => null,
    android: {
      computer: () => computer,
      setComputer: (url) => (computer = url),
      books: () => books,
      setBooks: (url) => (books = url),
      reciting: () => {},
    },
    remoteLibrary: () => `${books ?? computer}:9933`,
  });
  const ask = (path: string, address?: string) =>
    phone(
      new Request(`http://127.0.0.1:8787${path}`, {
        ...(address === undefined ? {} : { method: "POST", body: JSON.stringify({ address }) }),
        headers: { host: "127.0.0.1:8787", cookie: `hifz-token=${token}` },
      }),
    );
  // laptop: Hifz with its library; pc: Hifz without one; anything else: nothing there
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    if (url.startsWith("http://laptop:9933/")) return Response.json([{ name: "shelf" }]);
    if (url.startsWith("http://pc:9933/")) return Response.json({ error: "none" }, { status: 503 });
    throw new TypeError("fetch failed");
  });
  try {
    expect(await (await ask("/android/companion")).json()).toEqual({ url: "http://pc", books: null });
    expect((await ask("/library/shelves")).status).toBe(503);

    const off = await ask("/android/books", "tablet");
    expect([off.status, await off.json()]).toEqual([502, { error: "unreachable", url: "http://tablet" }]);
    const none = await ask("/android/books", "pc");
    expect([none.status, await none.json()]).toEqual([502, { error: "none", url: "http://pc" }]);
    expect((await ask("/android/books", "http://")).status).toBe(400);
    expect(books).toBe(null);

    expect(await (await ask("/android/books", " laptop ")).json()).toEqual({ books: "http://laptop" });
    expect(await (await ask("/android/companion")).json()).toEqual({
      url: "http://pc",
      books: "http://laptop",
    });
    // read there from now on, with nothing started again
    expect(await (await ask("/library/shelves")).json()).toEqual([{ name: "shelf" }]);
    expect(asked.at(-1)).toBe("http://laptop:9933/library/shelves");

    // the phone sets no library up, and doesn't ask the computer for that
    const before404 = asked.length;
    expect([(await ask("/library/setup")).status, asked.length]).toEqual([404, before404]);

    // the companion's own computer isn't another one, and an empty box goes back to it, asking nobody
    computer = "http://laptop";
    expect(await (await ask("/android/books", "laptop")).json()).toEqual({ books: null });
    books = "http://pc";
    const before = asked.length;
    expect(await (await ask("/android/books", "")).json()).toEqual({ books: null });
    expect([books, asked.length]).toEqual([null, before]);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("site: the Android app is told when a recitation starts and is over", async () => {
  const said: boolean[] = [];
  const phone = site({
    folder: join(folder, "page"),
    token,
    port: 8787,
    chat: async () => null,
    android: {
      computer: () => null,
      setComputer: () => {},
      books: () => null,
      setBooks: () => {},
      reciting: (on) => said.push(on),
    },
  });
  for (const on of [true, false]) {
    const response = await phone(
      new Request("http://127.0.0.1:8787/android/reciting", {
        method: "POST",
        body: JSON.stringify({ on }),
        headers: { host: "127.0.0.1:8787", cookie: `hifz-token=${token}` },
      }),
    );
    expect(response.status).toBe(204);
  }
  expect(said).toEqual([true, false]);
});

test("site: the Android app hands a verse to another app, where its shell can", async () => {
  const shared: string[] = [];
  const asking = (share?: (text: string) => Promise<void>) => {
    const phone = site({
      folder: join(folder, "page"),
      token,
      port: 8787,
      chat: async () => null,
      android: {
        computer: () => null,
        setComputer: () => {},
        books: () => null,
        setBooks: () => {},
        reciting: () => {},
        ...(share ? { share } : {}),
      },
    });
    return (path: string, body?: unknown) =>
      phone(
        new Request(`http://127.0.0.1:8787${path}`, {
          ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
          headers: { host: "127.0.0.1:8787", cookie: `hifz-token=${token}` },
        }),
      );
  };
  const ask = asking(async (text) => {
    if (text === "refused") throw new Error("no app");
    shared.push(text);
  });
  expect(await (await ask("/android/companion")).json()).toEqual({ url: null, books: null, share: true });
  expect((await ask("/android/share", { text: "a verse" })).status).toBe(204);
  expect((await ask("/android/share", { text: "" })).status).toBe(400);
  expect((await ask("/android/share", { text: "refused" })).status).toBe(502);
  expect(shared).toEqual(["a verse"]);
  // an older shell: not offered, nor taken
  const old = asking();
  expect(await (await old("/android/companion")).json()).toEqual({ url: null, books: null });
  expect((await old("/android/share", { text: "a verse" })).status).toBe(405);
});
