// The classical library's tools: search, read, find_books, list_categories over an offline copy of
// al-Maktaba al-Shamela (8,589 books, 12.3M passages). The data is the Maktabati/shamela-bm25 index (a SQLite
// FTS5 database, `bm25_shamela.db`) and the small lookup table QAF built beside it (`meta.db`: each passage's
// book and place, each book's title, author and category), so `read` doesn't scan 23 GB. Ported from QAF's
// shamela_mcp.py; served to the agent by app/shamela-tools.ts.
//
// The index stores text normalized (no marks, أإآٱ as ا, ة as ه, ى as ي), and queries are normalized the same.

import type { DatabaseSync } from "node:sqlite";
import type { Tool } from "@sigmasd/acp-chat/tools";

const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u0640]/g;

/** The index's own normalization: queries must match it. */
export function normalizeShamela(text: string): string {
  return text
    .replace(MARKS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

const tokens = (text: string) =>
  normalizeShamela(text)
    .split(/[^\p{L}\p{N}_]+/u)
    .filter(Boolean);

/** A page as books cite it: "V02P045" is vol 2, p 45; Quran rows are "2:255". */
export function citeOf(page: string | null): string {
  const m = /^V(\d+)P(\d+)$/.exec(page ?? "");
  if (m) return `vol ${Number(m[1])}, p ${Number(m[2])}`;
  return /^\d+:\d+$/.test(page ?? "") ? `verse ${page}` : page || "?";
}

/**
 * Passages overlap a little (a few words cut from the end of one start the next): what `later` adds after
 * `earlier`, so the two read on without repeating.
 */
export function withoutOverlap(earlier: string, later: string): string {
  for (let size = Math.min(earlier.length, later.length, 200); size >= 12; size--) {
    if (earlier.endsWith(later.slice(0, size))) return later.slice(size);
  }
  return later;
}

/** Where `quote`'s words are in a passage's `text` (normalized alike), from `from` on: [start, end), or null. */
export function findQuote(text: string, quote: string, from = 0): [number, number] | null {
  const wanted = tokens(quote);
  if (wanted.length === 0) return null;
  const words = [...text.matchAll(/[\p{L}\p{N}_]+/gu)].map((m) => ({
    word: normalizeShamela(m[0]),
    start: m.index,
    end: m.index + m[0].length,
  }));
  for (let i = 0; i + wanted.length <= words.length; i++) {
    if (words[i].start < from) continue;
    if (wanted.every((word, k) => words[i + k].word === word))
      return [words[i].start, words[i + wanted.length - 1].end];
  }
  return null;
}

/**
 * The passage of a tool's output (search or read: each passage under its "[chunk N]") that has `quote`'s words,
 * or null.
 */
export function chunkWith(output: string, quote: string): number | null {
  const parts = output.split(/\[chunk (\d+)\]/);
  for (let i = 1; i + 1 < parts.length; i += 2) {
    if (findQuote(parts[i + 1], quote)) return Number(parts[i]);
  }
  return null;
}

/** A query as FTS5 terms: "quoted phrases" whole, other words one by one, normalized like the index. */
export function matchTerms(text: string): string[] {
  const phrases = [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const rest = text.replace(/"[^"]+"/g, " ");
  return [
    ...phrases
      .map(tokens)
      .filter((t) => t.length > 0)
      .map((t) => `"${t.join(" ")}"`),
    ...tokens(rest).map((t) => `"${t}"`),
  ];
}

type Book = { title: string; author: string; category: string; chunks: number };
type Hit = {
  rowid: number;
  book_id: string;
  title: string;
  author: string;
  page: string;
  category_ar: string;
  snip: string;
};

const integer = (description: string) => ({ type: "integer" as const, description });
const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  Math.max(min, Math.min(max, typeof value === "number" && Number.isInteger(value) ? value : fallback));

/** `fts`: bm25_shamela.db; `meta`: meta.db. Both opened read-only. */
export function shamelaTools(fts: DatabaseSync, meta: DatabaseSync): Tool[] {
  const books = new Map<number, Book>();
  for (const row of meta.prepare("SELECT book_id, title, author, category, n_chunks FROM book").all()) {
    const r = row as { book_id: number; title: string; author: string; category: string; n_chunks: number };
    books.set(r.book_id, { title: r.title, author: r.author, category: r.category, chunks: r.n_chunks });
  }
  const categories = [...new Set([...books.values()].map((b) => b.category).filter(Boolean))].sort();

  const find = (match: string, where: string, args: (string | number)[], limit: number) =>
    fts
      .prepare(
        `SELECT rowid, book_id, title, author, page, category_ar,
                snippet(chunks, 0, '«', '»', ' … ', 48) AS snip
         FROM chunks WHERE chunks MATCH ? ${where} ORDER BY bm25(chunks) LIMIT ?`,
      )
      .all(match, ...args, limit) as Hit[];
  const chunkAt = meta.prepare("SELECT book_id, seq FROM chunk WHERE rowid = ?");
  const around = meta.prepare(
    "SELECT rowid FROM chunk WHERE book_id = ? AND seq BETWEEN ? AND ? ORDER BY seq",
  );
  const textOf = fts.prepare("SELECT c0 AS text, c5 AS page FROM chunks_content WHERE id = ?");

  return [
    {
      name: "search",
      description:
        "Full-text (BM25) search across Shamela. Use Arabic keywords (several short searches with different wordings work better than one long one). Exact phrases: wrap them in double quotes, e.g. '\"انما الاعمال بالنيات\"'. Optional filters: category (an exact Arabic name from list_categories) or book_id. Returns chunk ids: pass them to `read` for the full passage.",
      input: {
        query: { type: "string", description: "Arabic words; quoted phrases match exactly" },
        category: { type: "string", description: "One of list_categories, e.g. التفسير" },
        book_id: integer("Only this book (from find_books or an earlier result)"),
        limit: integer("Results, 1-20 (8)"),
      },
      optional: ["category", "book_id", "limit"],
      run: ({ query, category, book_id: book, limit: wanted }) => {
        const limit = clamp(wanted, 1, 20, 8);
        let where = "";
        const args: (string | number)[] = [];
        if (typeof category === "string" && category) {
          where += " AND category_ar = ?";
          args.push(category);
        }
        if (typeof book === "number") {
          where += " AND book_id = ?";
          args.push(String(book));
        }
        const parts = matchTerms(String(query ?? ""));
        if (parts.length === 0) return "Empty query.";
        let rows = find(parts.join(" AND "), where, args, limit);
        let mode = "all terms";
        if (rows.length < limit && parts.length > 1) {
          // widen: any of the terms
          const seen = new Set(rows.map((r) => r.rowid));
          rows = [
            ...rows,
            ...find(parts.join(" OR "), where, args, limit).filter((r) => !seen.has(r.rowid)),
          ].slice(0, limit);
          mode = "all terms, then any term";
        }
        if (rows.length === 0)
          return "No results. Try other wordings or synonyms, fewer words, or no filters.";
        return [
          `${rows.length} results (${mode}):`,
          ...rows.map(
            (r) =>
              `\n[chunk ${r.rowid}] ${r.title} — ${r.author} (${citeOf(r.page)}) · ${r.category_ar} · book_id=${r.book_id}\n${r.snip}`,
          ),
        ].join("\n");
      },
    },
    {
      name: "read",
      description:
        "Read the full text of a chunk returned by `search`, with neighbouring chunks of the same book for context (before/after: 0-3 each). Chunks are about 512 tokens, overlapping a little.",
      input: {
        chunk_id: integer("A chunk id from search"),
        before: integer("Chunks before it, 0-3 (0)"),
        after: integer("Chunks after it, 0-3 (1)"),
      },
      optional: ["before", "after"],
      run: ({ chunk_id: id, before: b, after: a }) => {
        const before = clamp(b, 0, 3, 0);
        const after = clamp(a, 0, 3, 1);
        const at = chunkAt.get(Number(id)) as { book_id: number; seq: number } | undefined;
        if (!at) return `Unknown chunk ${String(id)}.`;
        const ids = (around.all(at.book_id, at.seq - before, at.seq + after) as { rowid: number }[]).map(
          (r) => r.rowid,
        );
        const book = books.get(at.book_id) ?? { title: "?", author: "?", category: "?", chunks: 0 };
        const out = [`${book.title} — ${book.author} · ${book.category} · book_id=${at.book_id}`];
        for (const rid of ids) {
          const chunk = textOf.get(rid) as { text: string; page: string } | undefined;
          if (!chunk) continue;
          out.push(
            `\n--- [chunk ${rid}] ${citeOf(chunk.page)}${rid === Number(id) ? " (requested)" : ""} ---\n${chunk.text}`,
          );
        }
        return out.join("\n");
      },
    },
    {
      name: "find_books",
      description:
        "Find books by (part of) their title or author's name, e.g. 'فتح الباري' or 'ابن تيميه'. Returns book_ids usable as a `search` filter.",
      input: {
        query: { type: "string", description: "Words of the title or the author's name" },
        category: { type: "string", description: "One of list_categories" },
        limit: integer("Books, 1-50 (15)"),
      },
      optional: ["category", "limit"],
      run: ({ query, category, limit: wanted }) => {
        const words = tokens(String(query ?? ""));
        const hits = [...books.entries()].filter(
          ([, b]) =>
            (!category || b.category === category) &&
            words.every((w) => normalizeShamela(`${b.title} ${b.author}`).includes(w)),
        );
        if (hits.length === 0) return "No matching books.";
        return hits
          .sort(([, a], [, b]) => b.chunks - a.chunks)
          .slice(0, clamp(wanted, 1, 50, 15))
          .map(([id, b]) => `book_id=${id} · ${b.title} — ${b.author} · ${b.category} · ${b.chunks} chunks`)
          .join("\n");
      },
    },
    {
      name: "list_categories",
      description:
        "The Arabic category names usable as the `category` filter (e.g. التفسير, التجويد والقراءات, شروح الحديث, الفقه الحنبلي).",
      input: {},
      run: () => categories.join("\n"),
    },
  ];
}
