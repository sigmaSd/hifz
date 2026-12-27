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
  // up to 600 characters: the books' own spelling, with its vowel marks, runs about twice the index's
  for (let size = Math.min(earlier.length, later.length, 600); size >= 12; size--) {
    if (earlier.endsWith(later.slice(0, size))) return later.slice(size);
  }
  return later;
}

/** Where `quote`'s words are in a passage's `text` (normalized alike), from `from` on: [start, end), or null. */
export function findQuote(text: string, quote: string, from = 0): [number, number] | null {
  const wanted = tokens(quote);
  if (wanted.length === 0) return null;
  // marks belong to their word (إِلَى in the books' own spelling)
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)].map((m) => ({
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

/**
 * Passages ranked at most in one step of a search (BM25 costs 5 µs a passage with the index in memory, 50 µs
 * with it on disk, as the 23 GB of it mostly are): a step with more matches ranks only its first ones, in the
 * library's order, and says so.
 */
export const RANKED = 50_000;
/**
 * A word in more passages than this (a sixth of them, like بن, قال, الله) doesn't count in the steps "k of the
 * n words": they'd match far too much, and BM25 would read its passages once for each group it's in.
 */
export const COMMON = 2_000_000;
/** A step "k of the n words" is an OR of every k words; past this many, the search goes on to "any word". */
const COMBINATIONS = 20;

function combinations<T>(items: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (items.length < k) return [];
  const [first, ...rest] = items;
  return [...combinations(rest, k - 1).map((c) => [first, ...c]), ...combinations(rest, k)];
}
const binomial = (n: number, k: number): number => (k === 0 ? 1 : (binomial(n - 1, k - 1) * n) / k);

/**
 * A search's steps, the closest matches first, each an FTS5 query: the words near each other, all of them, all
 * but one, all but two... and last, any of them. `parts`: the query's FTS5 terms; `passages`: how many passages
 * one is in, asked only past "all words". BM25 weighs each word alike in "k of n" (every word is in as many of
 * its ORed groups), so that step ranks its passages as the plain OR of the words would; "any word" takes the
 * rarest words, as many as RANKED passages hold (the others would only be ranked below them).
 */
export function* searchSteps(
  parts: string[],
  passages: (part: string) => number,
): Generator<{ label: string; match: string }> {
  if (parts.length === 1) {
    yield { label: "the query", match: parts[0] };
    return;
  }
  yield { label: "all words near each other", match: `NEAR(${parts.join(" ")}, 10)` };
  yield { label: "all words", match: parts.join(" AND ") };
  const words = parts.map((part) => ({ part, n: passages(part) }));
  const rare = words.filter((w) => w.n <= COMMON).map((w) => w.part);
  const common = words.filter((w) => w.n > COMMON).map((w) => w.part);
  const besides = common.length > 0 ? ` besides ${common.join(" ")}` : "";
  for (
    let k = Math.min(rare.length, parts.length - 1);
    k >= 2 && binomial(rare.length, k) <= COMBINATIONS;
    k--
  )
    yield {
      label: k === rare.length ? `all words${besides}` : `${k} of the ${rare.length} words${besides}`,
      match: combinations(rare, k)
        .map((c) => `(${c.join(" AND ")})`)
        .join(" OR "),
    };
  const any: string[] = [];
  let total = 0;
  for (const w of words.toSorted((a, b) => a.n - b.n)) {
    if (any.length > 0 && total + w.n > RANKED) break;
    any.push(w.part);
    total += w.n;
  }
  yield {
    label: any.length === parts.length ? "any word" : `any of ${any.join(" ")}`,
    match: any.join(" OR "),
  };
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
/**
 * The passages a filter keeps, as a rowid range: every book's passages are consecutive, and every category's
 * books too, so FTS5 only walks that range and never reads a passage to check its category. `check` is the
 * filter on the passages themselves, for an index where they aren't consecutive.
 */
type Range = { lo: number; hi: number; check: string; args: (string | number)[] };

const integer = (description: string) => ({ type: "integer" as const, description });
const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  Math.max(min, Math.min(max, typeof value === "number" && Number.isInteger(value) ? value : fallback));

/** The tools as an agent is shown them, apart from the library they run on: the phone lists them even while the
 *  computer with the books is off (app/shamela-tools.ts). */
const DEFINED = {
  search: {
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
  },
  read: {
    name: "read",
    description:
      "Read the full text of a chunk returned by `search`, with neighbouring chunks of the same book for context (before/after: 0-3 each). Chunks are about 512 tokens, overlapping a little.",
    input: {
      chunk_id: integer("A chunk id from search"),
      before: integer("Chunks before it, 0-3 (0)"),
      after: integer("Chunks after it, 0-3 (1)"),
    },
    optional: ["before", "after"],
  },
  find_books: {
    name: "find_books",
    description:
      "Find books by (part of) their title or author's name, e.g. 'فتح الباري' or 'ابن تيميه'. Returns book_ids usable as a `search` filter.",
    input: {
      query: { type: "string", description: "Words of the title or the author's name" },
      category: { type: "string", description: "One of list_categories" },
      limit: integer("Books, 1-50 (15)"),
    },
    optional: ["category", "limit"],
  },
  list_categories: {
    name: "list_categories",
    description:
      "The Arabic category names usable as the `category` filter (e.g. التفسير, التجويد والقراءات, شروح الحديث, الفقه الحنبلي).",
    input: {},
  },
} satisfies Record<string, Omit<Tool, "run">>;
export const SHAMELA_DEFINITIONS: Omit<Tool, "run">[] = Object.values(DEFINED);

/** `fts`: bm25_shamela.db; `meta`: meta.db. Both opened read-only. */
export function shamelaTools(fts: DatabaseSync, meta: DatabaseSync): Tool[] {
  const books = new Map<number, Book>();
  for (const row of meta.prepare("SELECT book_id, title, author, category, n_chunks FROM book").all()) {
    const r = row as { book_id: number; title: string; author: string; category: string; n_chunks: number };
    books.set(r.book_id, { title: r.title, author: r.author, category: r.category, chunks: r.n_chunks });
  }
  const categories = [...new Set([...books.values()].map((b) => b.category).filter(Boolean))].sort();

  const statements = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
  const sql = (db: DatabaseSync, text: string) => {
    const key = (db === fts ? "fts:" : "meta:") + text;
    let statement = statements.get(key);
    if (!statement) statements.set(key, (statement = db.prepare(text)));
    return statement;
  };

  // the rowids of a category's or a book's passages: [lo, hi], and whether they are all of that range
  const spans = new Map<string, Range>();
  const span = (key: string, where: string, value: string | number, check: string): Range => {
    let range = spans.get(key);
    if (!range) {
      const r = sql(
        meta,
        `SELECT min(c.rowid) AS lo, max(c.rowid) AS hi, count(*) AS n FROM chunk c ${where}`,
      ).get(value) as { lo: number | null; hi: number | null; n: number };
      range =
        r.lo === null || r.hi === null
          ? { lo: 1, hi: 0, check: "", args: [] }
          : { lo: r.lo, hi: r.hi, check: r.n === r.hi - r.lo + 1 ? "" : check, args: [] };
      if (range.check) range.args = [value];
      spans.set(key, range);
    }
    return range;
  };
  const rangeOf = (category: unknown, book: unknown): Range => {
    let range: Range = { lo: 0, hi: Number.MAX_SAFE_INTEGER, check: "", args: [] };
    const narrow = (other: Range) => {
      range = {
        lo: Math.max(range.lo, other.lo),
        hi: Math.min(range.hi, other.hi),
        check: range.check + other.check,
        args: [...range.args, ...other.args],
      };
    };
    if (typeof category === "string" && category)
      narrow(
        span(
          `c${category}`,
          "JOIN book b USING (book_id) WHERE b.category = ?",
          category,
          " AND category_ar = ?",
        ),
      );
    if (typeof book === "number")
      narrow(span(`b${book}`, "WHERE c.book_id = ?", book, " AND book_id = CAST(? AS INTEGER)"));
    return range;
  };

  // as integers: FTS5 ignores a rowid constraint on a real, which is how node:sqlite binds a number
  const within = (range: Range) => `rowid BETWEEN CAST(? AS INTEGER) AND CAST(? AS INTEGER)${range.check}`;
  /** How many passages match, up to `most`, and the last of them (in rowid order). */
  const count = (match: string, range: Range, most: number) =>
    sql(
      fts,
      `SELECT count(*) AS n, max(rowid) AS last FROM
         (SELECT rowid FROM chunks WHERE chunks MATCH ? AND ${within(range)} LIMIT ?)`,
    ).get(match, range.lo, range.hi, ...range.args, most) as { n: number; last: number | null };
  // ranked without the passages' text (SQLite would read every candidate's): only the results need it
  const ranked = (match: string, range: Range, limit: number) =>
    (
      sql(
        fts,
        `SELECT rowid FROM chunks WHERE chunks MATCH ? AND ${within(range)} ORDER BY bm25(chunks) LIMIT ?`,
      ).all(match, range.lo, range.hi, ...range.args, limit) as { rowid: number }[]
    ).map((r) => r.rowid);
  const hit = (match: string, rowid: number) =>
    sql(
      fts,
      `SELECT rowid, book_id, title, author, page, category_ar,
              snippet(chunks, 0, '«', '»', ' … ', 48) AS snip
       FROM chunks WHERE chunks MATCH ? AND rowid = CAST(? AS INTEGER)`,
    ).get(match, rowid) as Hit;
  const chunkAt = meta.prepare("SELECT book_id, seq FROM chunk WHERE rowid = ?");
  const around = meta.prepare(
    "SELECT rowid FROM chunk WHERE book_id = ? AND seq BETWEEN ? AND ? ORDER BY seq",
  );
  const textOf = fts.prepare("SELECT c0 AS text, c5 AS page FROM chunks_content WHERE id = ?");

  return [
    {
      ...DEFINED.search,
      run: ({ query, category, book_id: book, limit: wanted }) => {
        const limit = clamp(wanted, 1, 20, 8);
        const parts = matchTerms(String(query ?? ""));
        if (parts.length === 0) return "Empty query.";
        const range = rangeOf(category, book);
        const found: number[] = [];
        const notes: string[] = [];
        // a step's best passages after those found so far; only the first RANKED of a very common step's
        const step = (label: string, match: string) => {
          const { n, last } = count(match, range, RANKED);
          const before = found.length;
          if (n > 0)
            for (const rowid of ranked(
              match,
              { ...range, hi: n < RANKED ? range.hi : last! },
              limit + before,
            ))
              if (found.length < limit && !found.includes(rowid)) found.push(rowid);
          notes.push(
            `${label}: ${found.length - before}` +
              (n < RANKED
                ? ""
                : ` ranked among the first ${RANKED} passages with them: add rarer words or a filter`),
          );
        };
        // how many passages a word is in, up to COMMON + 1
        const passages = (part: string) => count(part, range, COMMON + 1).n;
        for (const { label, match } of searchSteps(parts, passages)) {
          if (found.length >= limit) break;
          step(label, match);
        }
        if (found.length === 0)
          return "No results. Try other wordings or synonyms, fewer words, or no filters.";
        // the snippets mark every word of the query
        const all = parts.join(" OR ");
        const rows = found.map((rowid) => hit(all, rowid));
        return [
          `${rows.length} results (${notes.join("; ")}):`,
          ...rows.map(
            (r) =>
              `\n[chunk ${r.rowid}] ${r.title} — ${r.author} (${citeOf(r.page)}) · ${r.category_ar} · book_id=${r.book_id}\n${r.snip}`,
          ),
        ].join("\n");
      },
    },
    {
      ...DEFINED.read,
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
      ...DEFINED.find_books,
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
      ...DEFINED.list_categories,
      run: () => categories.join("\n"),
    },
  ];
}
