// The classical library as books to read (the page's Library, app/ui/library.ts, through the routes of
// src/server/library.ts): its shelves (the categories), the books on each, and each book page by page, as
// al-Maktaba al-Shamela numbers them. The data is the companion's (src/shamela.ts): the index stores each book
// as passages of about 512 tokens, overlapping a little, each with the page it starts on ("V01P728": volume 1,
// page 728; "P45" in a book of one volume). A page here is the passages that start on it, read on without the
// words they share. The text is as the index stores it: no vowel marks, ة as ه, ى as ي.

import type { DatabaseSync } from "node:sqlite";
import { originalReader } from "./library-original.ts";
import { normalizeShamela, withoutOverlap } from "./shamela.ts";

export type BookInfo = { id: number; title: string; author: string; category: string };
export type Shelf = { name: string; books: number };
/** Where a page is, for the page to say in its language: volume and page, or the library's own label. */
export type Place = { volume: number | null; page: number | null; label: string };
export type Book = BookInfo & { pages: Place[] };
export type Page = {
  book: number;
  /** The books' own spelling (src/library-original.ts), else the index's normalized text. */
  original: boolean;
  /** Its index in the book's pages. */
  index: number;
  place: Place;
  text: string;
  /** Where each passage is in `text`: the companion cites them by id. */
  passages: { id: number; start: number; end: number }[];
};
export type Hit = { passage: number; page: number; snippet: string };

export type Library = {
  shelves(): Shelf[];
  /** By category, by words of the title or author, or by id (the reader's recent books). */
  books(filter: { category?: string; query?: string; ids?: number[] }): BookInfo[];
  book(id: number): Book | null;
  page(book: number, index: number): Page | null;
  /** Where a passage is: its book and page. */
  passage(id: number): { book: number; page: number } | null;
  /** The pages with these words (in this spelling, from the start of a word), the first 100. */
  search(book: number, query: string): Hit[];
};

const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;
const plain = (text: string) =>
  text
    .replace(MARKS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase();

/** "V01P728", "P45", "المقدمة_P3": the part of the book (volume, introduction…) and the page in it. */
export function placeOf(page: string | null): Place & { part: string } {
  const raw = page ?? "";
  const m = /^(.*?)_?P(\d+)$/.exec(raw);
  if (!m) return { part: raw, volume: null, page: null, label: raw };
  const volume = /^V(\d+)$/.exec(m[1]);
  return {
    part: m[1],
    volume: volume ? Number(volume[1]) : null,
    page: Number(m[2]),
    label: volume || m[1] === "" ? "" : m[1].replace(/_$/, ""),
  };
}

type Index = {
  info: BookInfo;
  /** Each page's place and passages (ids, in reading order). */
  pages: { place: Place; passages: number[] }[];
  pageOf: Map<number, number>;
};

/**
 * `fts`: bm25_shamela.db; `meta`: meta.db; `original`: original.db when the original text was fetched. All
 * opened read-only.
 */
export function libraryReader(
  fts: DatabaseSync,
  meta: DatabaseSync,
  original: DatabaseSync | null = null,
): Library {
  const originalOf = original ? originalReader(original) : () => null;
  const infos = new Map<number, BookInfo & { plain: string }>();
  for (const row of meta.prepare("SELECT book_id, title, author, category FROM book ORDER BY title").all()) {
    const r = row as { book_id: number; title: string; author: string; category: string };
    const info = { id: r.book_id, title: r.title, author: r.author, category: r.category ?? "" };
    infos.set(r.book_id, { ...info, plain: plain(`${r.title} ${r.author}`) });
  }
  const strip = (book: BookInfo & { plain: string }): BookInfo => ({
    id: book.id,
    title: book.title,
    author: book.author,
    category: book.category,
  });
  const chunksOf = meta.prepare("SELECT rowid, page, seq FROM chunk WHERE book_id = ? ORDER BY seq");
  const bookOfChunk = meta.prepare("SELECT book_id FROM chunk WHERE rowid = ?");
  const textOf = fts.prepare("SELECT c0 AS text FROM chunks_content WHERE id = ?");

  // the last books opened, worked out once: a big tafsir has tens of thousands of passages
  const indexes = new Map<number, Index>();
  const index = (id: number): Index | null => {
    const cached = indexes.get(id);
    if (cached) {
      indexes.delete(id);
      indexes.set(id, cached);
      return cached;
    }
    const info = infos.get(id);
    if (!info) return null;
    const rows = chunksOf.all(id) as { rowid: number; page: string | null; seq: number }[];
    // pages in the book's order, by part and then page number (the stored order of passages isn't always
    // the pages')
    const byPage = new Map<string, { place: ReturnType<typeof placeOf>; first: number; ids: number[] }>();
    for (const row of rows) {
      const key = row.page ?? "";
      let page = byPage.get(key);
      if (!page) byPage.set(key, (page = { place: placeOf(row.page), first: row.seq, ids: [] }));
      page.ids.push(row.rowid);
    }
    const partFirst = new Map<string, number>();
    for (const page of byPage.values())
      partFirst.set(page.place.part, Math.min(partFirst.get(page.place.part) ?? Infinity, page.first));
    // volumes by number; other parts (an introduction, the pages of a book of one volume) where they come:
    // before the volumes if they come before them
    const firstVolume = Math.min(
      ...[...partFirst].filter(([part]) => /^V\d+$/.test(part)).map(([, first]) => first),
    );
    const partKey = (part: string): [number, number] => {
      const volume = /^V(\d+)$/.exec(part);
      if (volume) return [1, Number(volume[1])];
      const first = partFirst.get(part) ?? 0;
      return [first < firstVolume ? 0 : 2, first];
    };
    const pages = [...byPage.values()].sort((a, b) => {
      const [pa, pb] = [partKey(a.place.part), partKey(b.place.part)];
      return pa[0] - pb[0] || pa[1] - pb[1] || (a.place.page ?? 0) - (b.place.page ?? 0) || a.first - b.first;
    });
    const built: Index = {
      info: strip(info),
      pages: pages.map(({ place, ids }) => ({
        place: { volume: place.volume, page: place.page, label: place.label },
        passages: ids,
      })),
      pageOf: new Map(),
    };
    built.pages.forEach((page, n) => page.passages.forEach((passage) => built.pageOf.set(passage, n)));
    indexes.set(id, built);
    if (indexes.size > 6) indexes.delete(indexes.keys().next().value!);
    return built;
  };
  const text = (id: number) => (textOf.get(id) as { text: string } | undefined)?.text ?? "";

  return {
    shelves() {
      const counts = new Map<string, number>();
      for (const info of infos.values()) counts.set(info.category, (counts.get(info.category) ?? 0) + 1);
      return [...counts]
        .filter(([name]) => name)
        .map(([name, books]) => ({ name, books }))
        .sort((a, b) => b.books - a.books);
    },
    books({ category, query, ids }) {
      if (ids) return ids.flatMap((id) => (infos.has(id) ? [strip(infos.get(id)!)] : []));
      const words = plain(query ?? "")
        .split(/\s+/)
        .filter(Boolean);
      const all = [...infos.values()].filter(
        (info) =>
          (category === undefined || info.category === category) &&
          words.every((word) => info.plain.includes(word)),
      );
      return (category === undefined ? all.slice(0, 200) : all).map(strip);
    },
    book(id) {
      const built = index(id);
      return built ? { ...built.info, pages: built.pages.map((page) => page.place) } : null;
    },
    page(book, n) {
      const built = index(book);
      const page = built?.pages[n];
      if (!built || !page) return null;
      // the books' own spelling when the page's passages (and the one before) all have it; else the index's
      const previous = n > 0 ? built.pages[n - 1].passages.at(-1)! : null;
      const originals = [...(previous === null ? [] : [previous]), ...page.passages].map(originalOf);
      const spelled = originals.every((text) => text !== null);
      const shown = (id: number) => (spelled ? originalOf(id)! : text(id));
      // read on from the passage before it (the last of the page before), without the words they share
      let before = previous === null ? "" : shown(previous);
      let joined = "";
      const passages: Page["passages"] = [];
      for (const id of page.passages) {
        const whole = shown(id);
        const rest = before ? withoutOverlap(before, whole) : whole;
        // no words shared: a space between them, so the last word of one and the first of the next stay apart
        if (joined && rest === whole) joined += " ";
        passages.push({ id, start: joined.length, end: joined.length + rest.length });
        joined += rest;
        before = whole;
      }
      return { book, index: n, original: spelled, place: page.place, text: joined, passages };
    },
    passage(id) {
      const row = bookOfChunk.get(id) as { book_id: number } | undefined;
      const page = row ? index(row.book_id)?.pageOf.get(id) : undefined;
      return row && page !== undefined ? { book: row.book_id, page } : null;
    },
    search(book, query) {
      // the book's own passages, read through (the index's search would go through every book first)
      const built = index(book);
      const wanted = normalizeShamela(query.replace(/[^\p{L}\p{N}\s]/gu, " "));
      if (!built || wanted.length < 2) return [];
      const hits: Hit[] = [];
      for (const [n, page] of built.pages.entries()) {
        for (const id of page.passages) {
          const passage = text(id);
          const at = ` ${passage} `.indexOf(` ${wanted}`);
          if (at < 0) continue;
          const start = Math.max(at - 60, 0);
          const end = Math.min(at + wanted.length + 60, passage.length);
          hits.push({
            passage: id,
            page: n,
            snippet: `${start > 0 ? "… " : ""}${passage.slice(start, at)}«${passage.slice(at, at + wanted.length)}»${passage.slice(at + wanted.length, end)}${end < passage.length ? " …" : ""}`,
          });
          break; // one hit a page
        }
        if (hits.length >= 100) break;
      }
      return hits;
    },
  };
}
