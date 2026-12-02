// The library's routes (read-only JSON, for app/ui/library.ts), behind the site's guard (src/server/site.ts):
//
//   GET /library/shelves                       the categories, with how many books each
//   GET /library/books?category=… | ?q=… | ?ids=1,2   books on a shelf, by title or author, by id
//   GET /library/book/<id>                     a book and its pages (their places)
//   GET /library/book/<id>/page/<n>            the text of its page n (from 0)
//   GET /library/book/<id>/search?q=…          the pages with these words
//   GET /library/passage/<id>                  where a passage the companion cited is: its book and page
//
// 503 when the library isn't set up (local/config.json), so the page can tell that from a missing book.

import type { Library } from "../library.ts";

const HEADERS = {
  "x-content-type-options": "nosniff",
  "content-type": "application/json",
  "cache-control": "no-cache",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: HEADERS });

/** The response to a /library/ address, or null when it isn't one. */
export function libraryRoute(url: URL, library: Library | null): Response | null {
  const path = url.pathname;
  if (!path.startsWith("/library/")) return null;
  if (!library) return json(503, { error: "No classical library here (local/config.json)." });
  const missing = json(404, { error: "Not in the library." });
  const id = (text: string) => (/^\d{1,12}$/.test(text) ? Number(text) : null);
  const parts = path.slice("/library/".length).split("/");

  if (parts.length === 1 && parts[0] === "shelves") return json(200, library.shelves());
  if (parts.length === 1 && parts[0] === "books") {
    const category = url.searchParams.get("category");
    const query = url.searchParams.get("q");
    const ids = url.searchParams.get("ids");
    if (ids !== null) {
      const list = ids.split(",").map(id);
      if (list.some((n) => n === null) || list.length > 100) return missing;
      return json(200, library.books({ ids: list as number[] }));
    }
    return json(
      200,
      library.books({ ...(category !== null ? { category } : {}), ...(query !== null ? { query } : {}) }),
    );
  }
  if (parts[0] === "passage" && parts.length === 2) {
    const n = id(parts[1]);
    const found = n === null ? null : library.passage(n);
    return found ? json(200, found) : missing;
  }
  if (parts[0] === "book" && parts.length >= 2) {
    const book = id(parts[1]);
    if (book === null) return missing;
    if (parts.length === 2) {
      const found = library.book(book);
      return found ? json(200, found) : missing;
    }
    if (parts.length === 4 && parts[2] === "page") {
      const n = id(parts[3]);
      const found = n === null ? null : library.page(book, n);
      return found ? json(200, found) : missing;
    }
    if (parts.length === 3 && parts[2] === "search")
      return json(200, library.search(book, url.searchParams.get("q") ?? ""));
  }
  return missing;
}
