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

import { timingSafeEqual } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { AUDIO_ORIGINS } from "../recitation.ts";
import type { Library } from "../library.ts";
import { libraryRoute } from "./library.ts";

export type SiteOptions = {
  /** The built page: app/ui/dist. */
  folder: string;
  token: string;
  port: number;
  /** The chat's routes: null when the request isn't one of them. */
  chat: (request: Request) => Promise<Response | null>;
  /** The classical library, when it's set up now (it can come and go with local/config.json). */
  library?: () => Library | null;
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
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

export function site(options: SiteOptions): (request: Request) => Promise<Response> {
  const hosts = new Set([`127.0.0.1:${options.port}`, `localhost:${options.port}`]);
  const expected = Buffer.from(options.token);
  const root = normalize(options.folder + sep);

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
    if (path.endsWith("/")) path += "index.html";
    const file = normalize(join(root, path));
    if (!file.startsWith(root)) return text(404, "Nothing here.");
    try {
      if (!statSync(file).isFile()) return text(404, "Nothing here.");
    } catch {
      return text(404, "Nothing here.");
    }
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
