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

import { timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { AUDIO_ORIGINS } from "../recitation.ts";
import type { Library } from "../library.ts";
import type { librarySetup } from "../library-setup.ts";
import { libraryRoute } from "./library.ts";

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
};

/** What the Android app tells the page, and does for it: where its companion is (llamatop on one of the user's
 *  computers, over Tailscale). */
export type Android = {
  /** Its API ("http://pc:9931/v1"), or null before it's set. */
  companion(): string | null;
  setCompanion(url: string): void;
};

/** llamatop's gateway at what the reader typed ("pc", "pc:9931", "http://pc.tailnet.ts.net:9931"): its API's
 *  address, or null when it isn't one. */
export function companionApi(typed: string): string | null {
  const text = typed.trim().replace(/\/+$/, "").replace(/\/v1$/, "");
  if (!text) return null;
  try {
    const url = new URL(/^https?:\/\//.test(text) ? text : `http://${text}`);
    if (!url.port && url.protocol === "http:") url.port = "9931";
    return `${url.origin}/v1`;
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

    // the Android app's companion: where it is, and a new address, kept once a llamatop answers there
    const android = options.android;
    if (url.pathname === "/android/companion" && android) {
      if (request.method === "GET") return Response.json({ url: android.companion() }, { headers: HEADERS });
      if (request.method === "POST") {
        const { address } = (await request.json().catch(() => ({}))) as { address?: unknown };
        const api = typeof address === "string" ? companionApi(address) : null;
        if (!api) return Response.json({ error: "address" }, { status: 400, headers: HEADERS });
        try {
          const answer = await fetch(`${api}/models`, { signal: AbortSignal.timeout(8000) });
          if (!answer.ok) throw new Error(`${answer.status}`);
        } catch {
          return Response.json({ error: "unreachable", url: api }, { status: 502, headers: HEADERS });
        }
        android.setCompanion(api);
        return Response.json({ url: api }, { headers: HEADERS });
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

    const library = libraryRoute(url, options.library?.() ?? null);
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
