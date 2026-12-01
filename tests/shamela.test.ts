// The library's tools against a small made-up library with the real one's schema (its text: made-up
// commentary, not scripture).

import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vite-plus/test";
import { citeOf, normalizeShamela, shamelaTools } from "../src/shamela.ts";

const folder = mkdtempSync(join(tmpdir(), "hifz-shamela-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

// [rowid, book, page, text]
const passages: [number, number, string, string][] = [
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
const tools = shamelaTools(
  new DatabaseSync(join(folder, "bm25_shamela.db"), { readOnly: true }),
  new DatabaseSync(join(folder, "meta.db"), { readOnly: true }),
);
const run = (name: string, input: Record<string, unknown>) =>
  tools.find((t) => t.name === name)!.run(input) as string;

test("shamela: queries are normalized like the index (marks, alif forms, ta marbuta, alif maqsura)", () => {
  expect(normalizeShamela("الصَّلاة الوُسطى  أُخرى")).toBe("الصلاه الوسطي اخري");
  expect(citeOf("V02P045")).toBe("vol 2, p 45");
  expect(citeOf("2:255")).toBe("verse 2:255");
});

test("shamela: search finds passages by words in any spelling, with their book, page and chunk id", () => {
  const found = run("search", { query: "الصلاة الوسطى" });
  expect(found).toMatch(/^1 results \(all terms/);
  expect(found).toContain("[chunk 11] تفسير مثال — مؤلف اول (vol 1, p 10) · التفسير · book_id=7");
  expect(found).toContain("«الصلاه» «الوسطي»");
  // all words first, then any of them
  expect(run("search", { query: "صلاه القراء" })).toContain("then any term");
  // a quoted phrase is exact; filters narrow
  expect(run("search", { query: '"صلاه الصبح"' })).toContain("[chunk 12]");
  expect(run("search", { query: "صلاه", category: "التجويد والقراءات" })).toMatch(/^No results/);
  expect(run("search", { query: "القراء", book_id: 9 })).toContain("[chunk 21]");
  expect(run("search", { query: "؟ !" })).toBe("Empty query.");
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
    "book_id=9 · كتاب القراءات — مؤلف ثان · التجويد والقراءات · 1 chunks",
  );
  expect(run("find_books", { query: "مؤلف", category: "التفسير" })).toContain("book_id=7");
  expect(run("find_books", { query: "لا يوجد" })).toBe("No matching books.");
  expect(run("list_categories", {})).toBe("التجويد والقراءات\nالتفسير");
});
