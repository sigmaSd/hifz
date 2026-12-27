// What the local server (app/serve.ts) answers: the built page (app/ui/dist) and the companion's routes
// (acp-chat's chatServer, under /chat/).
//
// The companion drives your own agents on your subscriptions, so only you get in (as digest's src/site.ts):
//
// - Only this machine: the server listens on 127.0.0.1, and a request must name it (Host 127.0.0.1:<port>
//   or localhost:<port>), so a web page can't reach it through a domain pointed at 127.0.0.1.
// - Only your browser: the address the server prints carries a token; opening it sets a cookie (HttpOnly,
//   SameSite=Strict) that every later request needs. Other sites' pages never send it.
// - Only this page's own posts: a request that changes something must come from the same origin (and the
//   chat routes want JSON).
//
// /library/… reads the classical library (when it's set up), for the page's Library: src/server/library.ts.
// /library/setup… sets the library up from the page (src/library-setup.ts).
// /desktop/… only in the desktop app: its version, and the update it found (shell/electron/updates.ts).
// /user-themes/ the reader's own mushaf themes (docs/themes.md): their names, and their files.
// /riwaya     the riwaya the reader reads (src/riwayat.ts): which, and another chosen (src/server/hifz.ts).

import { timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { AUDIO_ORIGINS } from "../recitation.ts";
import type { Library } from "../library.ts";
import type { librarySetup } from "../library-setup.ts";
import { libraryRoute } from "./library.ts";
import type { Offline } from "./offline.ts";

type Setup = ReturnType<typeof librarySetup>;

export type SiteOptions = {
  /** The built page: app/ui/dist. */
  folder: string;
  /** Another folder of the page's files, looked in after it (the desktop app's mushaf and timings). */
  more?: string;
  token: string;
  port: number;
  /** The chat's routes: null when the request isn't one of them. */
  chat: (request: Request) => Promise<Response | null>;
  /** The classical library, when it's set up now (it can come and go with local/config.json). */
  library?: () => Library | null;
  /** The classical library's setup from the page, where it isn't set up (src/library-setup.ts). */
  setup?: Setup;
  /** The reader's own mushaf themes: a folder of CSS files (and their pictures), served under /user-themes/. */
  themes?: string;
  /** Before a file is looked for: fetch it if it's one that can be fetched (a recitation's timings). */
  prepare?: (path: string) => Promise<void>;
  /** The desktop app around the server. */
  desktop?: Desktop;
  /** The Android app around it (shell/android/main.ts). */
  android?: Android;
  /** Where the library is read when it isn't here: Hifz on another of the user's computers ("http://pc:9933"),
   *  its library's routes shared there (src/server/hifz.ts shareLibrary). */
  remoteLibrary?: () => string | null;
  /** Recitations kept on this device, for listening offline (src/server/offline.ts). */
  offline?: Offline;
  /** The riwaya read, and another chosen (src/server/hifz.ts). */
  riwayat?: { state(): RiwayaState; choose(id: string): Promise<void> };
};

/** What the page is told of the riwayat (GET /riwaya): the one read, those ready to read, and whether one
 *  that isn't can be fetched here. */
export type RiwayaState = { current: string; ready: string[]; canFetch: boolean };

/** The ports on the user's computers the Android app reaches over Tailscale: llamatop's gateway, acp-chat's
 *  (Llama Chat: Claude, Codex, opencode), and Hifz's library (src/server/hifz.ts shareLibrary). */
export const LLAMATOP_PORT = 9931;
export const GATEWAY_PORT = 9932;
export const LIBRARY_PORT = 9933;

/** What the Android app tells the page, and does for it: which of the user's computers its companion and its
 *  library are on (over Tailscale). */
export type Android = {
  /** "http://pc", or null before it's set. */
  computer(): string | null;
  setComputer(url: string): void;
  /** Another computer the library is on ("http://laptop"); null: the companion's. */
  books(): string | null;
  setBooks(url: string | null): void;
  /** A recitation started, or is over: the app keeps running meanwhile, with a notification. */
  reciting(on: boolean): void;
  /** Hands a text to another app, the reader choosing which; left out where the shell can't. */
  share?(text: string): Promise<void>;
};

/** The computer the reader typed ("pc", "pc.tailnet.ts.net", "http://pc"), as "http://pc"; null when it isn't
 *  one. A port typed is left out: each service has its own (above). */
export function computerAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text) return null;
  try {
    const url = new URL(/^https?:\/\//.test(text) ? text : `http://${text}`);
    return url.hostname ? `http://${url.hostname.includes(":") ? `[${url.hostname}]` : url.hostname}` : null;
  } catch {
    return null;
  }
}

/** What the desktop app tells the page, and does for it. */
export type Desktop = {
  version: string;
  /** A new version: downloaded and ready (it installs on restart), or out (a .rpm/.deb: to download). */
  update(): { ready?: string; out?: string };
  /** Restart into the version downloaded. */
  install(): void;
  /** The releases page, in the system's browser. */
  download(): void;
  /** A folder, picked by the user in the system's dialog (null: cancelled). */
  chooseFolder?: () => Promise<string | null>;
  /** A folder of ours (the themes'), shown in the system's file manager. */
  showFolder?: (folder: string) => void;
};

/** The library's answer from Hifz on the user's computer: its status and JSON, or 502 when it's out of
 *  reach (the computer off, Hifz closed there). */
async function fromRemote(address: string): Promise<Response> {
  try {
    const answer = await fetch(address, { signal: AbortSignal.timeout(15000) });
    return new Response(await answer.arrayBuffer(), {
      status: answer.status,
      // whose answer it is: that computer without a library isn't this one without
      headers: { ...HEADERS, "content-type": "application/json; charset=utf-8", "x-library": "remote" },
    });
  } catch {
    return Response.json(
      { error: "The computer's library is out of reach." },
      { status: 502, headers: HEADERS },
    );
  }
}

/** Whether Hifz at `address` (its library's port) shares a library: "none" when it's open without one. */
async function sharesLibrary(address: string): Promise<"yes" | "none" | "unreachable"> {
  try {
    const answer = await fetch(`${address}/library/shelves`, { signal: AbortSignal.timeout(6000) });
    return answer.ok ? "yes" : answer.status === 503 ? "none" : "unreachable";
  } catch {
    return "unreachable";
  }
}

/** Whether an OpenAI-style server answers at `api` (".../v1"). */
async function answers(api: string): Promise<boolean> {
  try {
    return (await fetch(`${api}/models`, { signal: AbortSignal.timeout(6000) })).ok;
  } catch {
    return false;
  }
}

const COOKIE = "hifz-token";

const HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  // Only our own scripts, fonts and connections, and the recitations' audio (its CDN: src/recitation.ts).
  // Inline styles: the chat panel's shadow DOM has its own.
  "content-security-policy": `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src 'self' ${AUDIO_ORIGINS.join(" ")}; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

export function site(options: SiteOptions): (request: Request) => Promise<Response> {
  const hosts = new Set([`127.0.0.1:${options.port}`, `localhost:${options.port}`]);
  const expected = Buffer.from(options.token);
  const roots = [options.folder, ...(options.more ? [options.more] : [])].map((folder) =>
    normalize(folder + sep),
  );

  return async (request) => {
    const url = new URL(request.url);
    const host = request.headers.get("host") ?? "";
    if (!hosts.has(host)) return text(403, "This server only answers on its own address.");

    const given = url.searchParams.get("token");
    if (given !== null) {
      if (!same(given))
        return text(403, "That token isn't this server's: use the address `pnpm start` printed.");
      url.searchParams.delete("token");
      return new Response(null, {
        status: 303,
        headers: {
          location: url.pathname + url.search,
          "set-cookie": `${COOKIE}=${options.token}; Path=/; HttpOnly; SameSite=Strict`,
        },
      });
    }
    if (!same(cookie(request, COOKIE) ?? "")) {
      return text(403, "Open the address `pnpm start` printed (it ends with ?token=…) to use this browser.");
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      const origin = request.headers.get("origin");
      if (origin !== null && origin !== `http://${host}`) return text(403, "Not from this page.");
    }

    const chat = await options.chat(request);
    if (chat) return chat;

    // the classical library's setup (src/library-setup.ts): its state, start, stop, another folder
    const setup = options.setup;
    // none here (the phone's books are a computer's): not asked of the computer either
    if (url.pathname.startsWith("/library/setup") && !setup) return text(404, "No setup here.");
    if (url.pathname.startsWith("/library/setup") && setup) {
      if (url.pathname === "/library/setup" && request.method === "GET")
        return Response.json(
          { ...setup.state(), canChoose: Boolean(options.desktop?.chooseFolder) },
          { headers: HEADERS },
        );
      if (request.method !== "POST") return text(405, "POST here.");
      if (url.pathname === "/library/setup/start") setup.start(url.searchParams.get("original") === "1");
      else if (url.pathname === "/library/setup/stop") setup.stop();
      else if (url.pathname === "/library/setup/choose" && options.desktop?.chooseFolder) {
        const folder = await options.desktop.chooseFolder();
        if (folder) setup.choose(folder);
      } else return text(404, "Nothing here.");
      return Response.json(
        { ...setup.state(), canChoose: Boolean(options.desktop?.chooseFolder) },
        { headers: HEADERS },
      );
    }

    // the Android app's computer: which, and a new one, kept once llamatop or acp-chat's gateway answers there
    const android = options.android;
    if (url.pathname === "/android/companion" && android) {
      if (request.method === "GET")
        return Response.json(
          {
            url: android.computer(),
            books: android.books(),
            ...(android.share ? { share: true } : {}),
          },
          { headers: HEADERS },
        );
      if (request.method === "POST") {
        const { address } = (await request.json().catch(() => ({}))) as { address?: unknown };
        const at = typeof address === "string" ? computerAddress(address) : null;
        if (!at) return Response.json({ error: "address" }, { status: 400, headers: HEADERS });
        const [llamatop, gateway] = await Promise.all([
          answers(`${at}:${LLAMATOP_PORT}/v1`),
          answers(`${at}:${GATEWAY_PORT}/v1`),
        ]);
        if (!llamatop && !gateway)
          return Response.json({ error: "unreachable", url: at }, { status: 502, headers: HEADERS });
        android.setComputer(at);
        return Response.json({ url: at, llamatop, gateway }, { headers: HEADERS });
      }
    }

    // the computer its books are on, when that's another one: kept once Hifz there shares a library; none typed,
    // the companion's again
    if (url.pathname === "/android/books" && android && request.method === "POST") {
      const { address } = (await request.json().catch(() => ({}))) as { address?: unknown };
      if (typeof address === "string" && !address.trim()) {
        android.setBooks(null);
        return Response.json({ books: null }, { headers: HEADERS });
      }
      const at = typeof address === "string" ? computerAddress(address) : null;
      if (!at) return Response.json({ error: "address" }, { status: 400, headers: HEADERS });
      const shared = await sharesLibrary(`${at}:${LIBRARY_PORT}`);
      if (shared !== "yes")
        return Response.json({ error: shared, url: at }, { status: 502, headers: HEADERS });
      const books = at === android.computer() ? null : at;
      android.setBooks(books);
      return Response.json({ books }, { headers: HEADERS });
    }

    // a recitation started, or is over: the app keeps running meanwhile
    if (url.pathname === "/android/reciting" && android && request.method === "POST") {
      const { on } = (await request.json().catch(() => ({}))) as { on?: unknown };
      android.reciting(on === true);
      return new Response(null, { status: 204, headers: HEADERS });
    }

    // a verse shared with another app
    if (url.pathname === "/android/share" && android?.share && request.method === "POST") {
      const { text } = (await request.json().catch(() => ({}))) as { text?: unknown };
      if (typeof text !== "string" || !text) return new Response(null, { status: 400, headers: HEADERS });
      const shared = await android.share(text).then(
        () => true,
        () => false,
      );
      return new Response(null, { status: shared ? 204 : 502, headers: HEADERS });
    }

    // recitations kept for offline: which, more of them, fewer, and their audio
    const riwayat = options.riwayat;
    if (url.pathname === "/riwaya" && riwayat) {
      const fresh = { ...HEADERS, "cache-control": "no-store" };
      if (request.method === "GET") return Response.json(riwayat.state(), { headers: fresh });
      if (request.method === "POST") {
        const { id } = (await request.json().catch(() => ({}))) as { id?: unknown };
        if (typeof id !== "string") return text(400, "Which riwaya?");
        try {
          await riwayat.choose(id);
        } catch (error) {
          return Response.json({ error: (error as Error).message }, { status: 502, headers: fresh });
        }
        return Response.json(riwayat.state(), { headers: fresh });
      }
    }

    const offline = options.offline;
    if (offline && url.pathname.startsWith("/recitations/")) {
      if (url.pathname === "/recitations/saved" && request.method === "GET")
        return Response.json(offline.state(), { headers: { ...HEADERS, "cache-control": "no-store" } });
      const change = /^\/recitations\/(save|remove)$/.exec(url.pathname);
      if (change && request.method === "POST") {
        const { reciter, suras } = (await request.json().catch(() => ({}))) as {
          reciter?: unknown;
          suras?: unknown;
        };
        if (
          typeof reciter !== "string" ||
          !Array.isArray(suras) ||
          !suras.every((n) => typeof n === "number")
        )
          return text(400, "Which reciter, which suras?");
        if (change[1] === "save") offline.save(reciter, suras as number[]);
        else offline.remove(reciter, suras as number[]);
        return Response.json(offline.state(), { headers: HEADERS });
      }
      const audio = offline.route(url.pathname, request);
      if (audio) {
        for (const [key, value] of Object.entries(HEADERS)) audio.headers.set(key, value);
        return audio;
      }
    }

    const desktop = options.desktop;
    if (url.pathname.startsWith("/desktop/") && desktop) {
      if (url.pathname === "/desktop/update" && request.method === "GET")
        return Response.json({ version: desktop.version, ...desktop.update() }, { headers: HEADERS });
      if (request.method === "POST" && url.pathname === "/desktop/update/install") desktop.install();
      else if (request.method === "POST" && url.pathname === "/desktop/themes/show" && options.themes)
        desktop.showFolder?.(options.themes);
      else if (request.method === "POST" && url.pathname === "/desktop/update/download") desktop.download();
      else return text(404, "Nothing here.");
      return new Response(null, { status: 204, headers: HEADERS });
    }
    if (request.method !== "GET" && request.method !== "HEAD") return text(405, "Only GET here.");

    const here = options.library?.() ?? null;
    const remote = !here && url.pathname.startsWith("/library/") ? (options.remoteLibrary?.() ?? null) : null;
    if (remote) return fromRemote(`${remote}${url.pathname}${url.search}`);
    const library = libraryRoute(url, here);
    if (library) {
      for (const [name, value] of Object.entries(HEADERS)) library.headers.set(name, value);
      return request.method === "HEAD" ? new Response(null, library) : library;
    }

    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return text(400, "Bad address.");
    }
    // the reader's own themes: their names (each a .css file in the folder), then their files
    const themes = options.themes;
    if (path === "/user-themes/")
      return Response.json(
        {
          folder: themes ?? null,
          themes: themes ? themeNames(themes) : [],
          canShow: Boolean(themes && options.desktop?.showFolder),
        },
        { headers: { ...HEADERS, "cache-control": "no-cache" } },
      );
    const own = path.startsWith("/user-themes/") && themes ? normalize(themes + sep) : null;
    if (path.endsWith("/")) path += "index.html";
    if (!own && options.prepare) await options.prepare(path);
    const file = (own ? [own] : roots)
      .map((root) => ({ root, file: normalize(join(root, own ? path.slice("/user-themes/".length) : path)) }))
      .find(({ root, file }) => file.startsWith(root) && isFile(file))?.file;
    if (!file) return text(404, "Nothing here.");
    const type = TYPES[extname(file)] ?? "application/octet-stream";
    return new Response(request.method === "HEAD" ? null : readFileSync(file), {
      headers: {
        ...HEADERS,
        "content-type": type,
        // Vite's hashed files never change; the page and the text are checked each time
        "cache-control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
      },
    });
  };

  function same(token: string): boolean {
    const candidate = Buffer.from(token);
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  }
}

/** The themes in a folder: its .css files' names, in order. */
function themeNames(folder: string): string[] {
  try {
    return readdirSync(folder)
      .filter((name) => name.endsWith(".css") && isFile(join(folder, name)))
      .map((name) => name.slice(0, -4))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function cookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

function text(status: number, message: string): Response {
  return new Response(`${message}\n`, {
    status,
    headers: { ...HEADERS, "content-type": "text/plain; charset=utf-8" },
  });
}
