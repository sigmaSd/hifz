// The library's tools against a small made-up library with the real one's schema (its text: made-up
// commentary, not scripture).

import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vite-plus/test";
import {
  COMMON,
  RANKED,
  chunkWith,
  citeOf,
  findQuote,
  normalizeShamela,
  searchSteps,
  shamelaTools,
  withoutOverlap,
} from "../src/shamela.ts";

const folder = mkdtempSync(join(tmpdir(), "hifz-shamela-"));

// [rowid, book, page, text]; book 9's passages aren't consecutive (a real book's are), around book 7's
const passages: [number, number, string, string][] = [
  [10, 9, "V02P044", "باب الامالة عند القراء"],
  [11, 7, "V01P010", "قال المفسر الصلاه الوسطي هي صلاه العصر في قول اكثر اهل العلم"],
  [12, 7, "V01P011", "وقال اخرون هي صلاه الصبح وقيل غير ذلك"],
  [13, 7, "V01P012", "والقول الاول اصح لحديث رواه الشيخان"],
  [21, 9, "V02P045", "باب في القراءات واختلاف القراء في هذا الحرف"],
];
const books: Record<number, [string, string, string]> = {
  7: ["تفسير مثال", "مؤلف اول", "التفسير"],
  9: ["كتاب القراءات", "مؤلف ثان", "التجويد والقراءات"],
};
{
  const fts = new DatabaseSync(join(folder, "bm25_shamela.db"));
  fts.exec(`CREATE VIRTUAL TABLE chunks USING fts5(text_norm, point_id UNINDEXED, book_id UNINDEXED,
    title UNINDEXED, author UNINDEXED, page UNINDEXED, category_ar UNINDEXED, tokenize = 'unicode61')`);
  const add = fts.prepare(
    "INSERT INTO chunks(rowid, text_norm, point_id, book_id, title, author, page, category_ar) VALUES (?,?,?,?,?,?,?,?)",
  );
  for (const [rowid, book, page, text] of passages)
    add.run(rowid, text, `p${rowid}`, String(book), ...books[book].slice(0, 2), page, books[book][2]);
  fts.close();
  const meta = new DatabaseSync(join(folder, "meta.db"));
  meta.exec(`CREATE TABLE chunk(rowid INTEGER PRIMARY KEY, book_id INT, page TEXT, seq INT);
    CREATE TABLE book(book_id INT PRIMARY KEY, title TEXT, author TEXT, category TEXT, n_chunks INT);`);
  passages.forEach(([rowid, book, page]) =>
    meta
      .prepare("INSERT INTO chunk VALUES (?,?,?,?)")
      .run(rowid, book, page, passages.filter((p) => p[1] === book && p[0] < rowid).length),
  );
  for (const [id, [title, author, category]] of Object.entries(books))
    meta
      .prepare("INSERT INTO book VALUES (?,?,?,?,?)")
      .run(Number(id), title, author, category, passages.filter((p) => p[1] === Number(id)).length);
  meta.close();
}
const opened = [
  new DatabaseSync(join(folder, "bm25_shamela.db"), { readOnly: true }),
  new DatabaseSync(join(folder, "meta.db"), { readOnly: true }),
];
const tools = shamelaTools(opened[0], opened[1]);
// closed first: Windows can't delete an open file
afterAll(() => {
  for (const database of opened) database.close();
  rmSync(folder, { recursive: true, force: true });
});
const run = (name: string, input: Record<string, unknown>) =>
  tools.find((t) => t.name === name)!.run(input) as string;

test("shamela: queries are normalized like the index (marks, alif forms, ta marbuta, alif maqsura)", () => {
  expect(normalizeShamela("الصَّلاة الوُسطى  أُخرى")).toBe("الصلاه الوسطي اخري");
  expect(citeOf("V02P045")).toBe("vol 2, p 45");
  expect(citeOf("2:255")).toBe("verse 2:255");
});

test("shamela: search finds passages by words in any spelling, with their book, page and chunk id", () => {
  const found = run("search", { query: "الصلاة الوسطى" });
  expect(found).toMatch(/^1 results \(all words near each other: 1; all words: 0; any word: 0\):/);
  expect(found).toContain("[chunk 11] تفسير مثال — مؤلف اول (vol 1, p 10) · التفسير · book_id=7");
  expect(found).toContain("«الصلاه» «الوسطي»");
  // all words first, then any of them
  expect(run("search", { query: "صلاه القراء" })).toMatch(/^4 results \(.*all words: 0; any word: 4\)/);
  // a quoted phrase is exact; filters narrow
  expect(run("search", { query: '"صلاه الصبح"' })).toContain("[chunk 12]");
  expect(run("search", { query: "صلاه", category: "التجويد والقراءات" })).toMatch(/^No results/);
  expect(run("search", { query: "القراء", book_id: 9 })).toContain("[chunk 21]");
  expect(run("search", { query: "القراء", book_id: 9 })).toContain("[chunk 10]");
  expect(run("search", { query: "صلاه", category: "التفسير" })).toMatch(/^2 results/);
  expect(run("search", { query: "صلاه", book_id: 9 })).toMatch(/^No results/);
  expect(run("search", { query: "؟ !" })).toBe("Empty query.");
});

test("shamela: no passage has all the words: those with most of them first, then those with any", () => {
  const found = run("search", { query: "الوسطى العصر الشيخان" });
  expect(found).toMatch(/^2 results \(.*all words: 0; 2 of the 3 words: 1; any word: 1\)/);
  expect(found.indexOf("[chunk 11]")).toBeLessThan(found.indexOf("[chunk 13]"));
});

test("shamela: a search's steps, closest first; very common words out of 'k of n' and 'any word'", () => {
  // the words "w0", "w1"..., each in that many passages
  const steps = (...ns: number[]) => [
    ...searchSteps(
      ns.map((_, i) => `"w${i}"`),
      (part) => ns[Number(/\d+/.exec(part)![0])],
    ),
  ];
  expect(steps(5).map((s) => s.label)).toEqual(["the query"]);
  const all = steps(10, 20, 30, 40);
  expect(all.map((s) => s.label)).toEqual([
    "all words near each other",
    "all words",
    "3 of the 4 words",
    "2 of the 4 words",
    "any word",
  ]);
  expect(all[0].match).toBe('NEAR("w0" "w1" "w2" "w3", 10)');
  // each word in as many of the groups, so BM25 ranks them as the plain OR of the words
  for (const step of all.slice(2, 4))
    expect(new Set(["w0", "w1", "w2", "w3"].map((w) => step.match.split(w).length)).size).toBe(1);
  // a word in most passages: in "all words" only; "any word" takes the rarest, as many as are ranked
  const common = steps(COMMON + 1, 10, RANKED - 5, 20);
  expect(common.map((s) => s.label)).toEqual([
    "all words near each other",
    "all words",
    'all words besides "w0"',
    '2 of the 3 words besides "w0"',
    'any of "w1" "w3"',
  ]);
  expect(common[1].match).toBe('"w0" AND "w1" AND "w2" AND "w3"');
  expect(common[2].match).toBe('("w1" AND "w2" AND "w3")');
  // too many groups: on to "any word"
  expect(steps(1, 2, 3, 4, 5, 6, 7).map((s) => s.label)).toEqual([
    "all words near each other",
    "all words",
    "6 of the 7 words",
    "any word",
  ]);
  // how common the words are is only asked past "all words"
  const asked: string[] = [];
  const lazy = searchSteps(['"a"', '"b"'], (part) => (asked.push(part), 1));
  lazy.next();
  lazy.next();
  expect(asked).toEqual([]);
  lazy.next();
  expect(asked).toEqual(['"a"', '"b"']);
});

test("shamela: read gives the passage with its neighbours in the same book", () => {
  const passage = run("read", { chunk_id: 12, before: 1, after: 1 });
  expect(passage.split("\n")[0]).toBe("تفسير مثال — مؤلف اول · التفسير · book_id=7");
  expect(passage.indexOf("[chunk 11]")).toBeLessThan(passage.indexOf("[chunk 12] vol 1, p 11 (requested)"));
  expect(passage).toContain("[chunk 13]");
  expect(passage).not.toContain("[chunk 21]");
  expect(run("read", { chunk_id: 999 })).toBe("Unknown chunk 999.");
});

test("shamela: books by title or author, and the categories", () => {
  expect(run("find_books", { query: "القراءات" })).toBe(
    "book_id=9 · كتاب القراءات — مؤلف ثان · التجويد والقراءات · 2 chunks",
  );
  expect(run("find_books", { query: "مؤلف", category: "التفسير" })).toContain("book_id=7");
  expect(run("find_books", { query: "لا يوجد" })).toBe("No matching books.");
  expect(run("list_categories", {})).toBe("التجويد والقراءات\nالتفسير");
});

test("shamela: a quote found in a passage however it's spelled, and in which passage of a tool's output", () => {
  const text = "قال المفسر الصلاه الوسطي هي صلاه العصر في قول اكثر اهل العلم";
  const [start, end] = findQuote(text, "الصَّلاة الوُسطى هي صلاة العصر")!;
  expect(text.slice(start, end)).toBe("الصلاه الوسطي هي صلاه العصر");
  // whole words only, in order
  expect(findQuote(text, "صلاه الوسطي")).toBeNull();
  expect(findQuote(text, "")).toBeNull();
  // from a place on (the passage cited, among those shown): a later occurrence
  const twice = "صلاه العصر ثم صلاه العصر";
  expect(findQuote(twice, "صلاة العصر", 3)).toEqual([14, 24]);
  expect(findQuote(twice, "صلاة العصر", 20)).toBeNull();
  const output = run("read", { chunk_id: 12, before: 1, after: 1 });
  expect(chunkWith(output, "صلاة الصبح")).toBe(12);
  expect(chunkWith(output, "رواه الشيخان")).toBe(13);
  expect(chunkWith(run("search", { query: "الصلاة الوسطى" }), "الوسطى هي صلاة العصر")).toBe(11);
  expect(chunkWith(output, "لا يوجد هذا")).toBeNull();
  expect(chunkWith("no chunks here", "صلاه")).toBeNull();
});

test("shamela: neighbouring passages read on without the words they share", () => {
  const earlier = "واخرج عبد بن حميد عن ابن عمر قال الصلاه الوسطي صلاه العصر";
  const later = "قال الصلاه الوسطي صلاه العصر واخرج ابن المنذر";
  expect(withoutOverlap(earlier, later)).toBe(" واخرج ابن المنذر");
  // too short a match to be an overlap: kept whole
  expect(withoutOverlap("قال هو", "هو قال")).toBe("هو قال");
});
