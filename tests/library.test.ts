// The library as books (src/library.ts) and its routes (src/server/library.ts), on a small made-up library
// with the real one's schema: passages that overlap, stored out of page order, in volumes or in one part with
// an introduction (its text: made-up commentary, not scripture).

import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vite-plus/test";
import { libraryReader, placeOf, type Library } from "../src/library.ts";
import { libraryRoute } from "../src/server/library.ts";

const folder = mkdtempSync(join(tmpdir(), "hifz-library-"));

// [rowid, book, page, text], in the order they're stored (seq)
const passages: [number, number, string, string][] = [
  [11, 7, "V01P001", "قال المفسر في اول الكتاب كلاما طويلا عن الصلاه الوسطي"],
  // stored before page 2: the reader puts it after
  [12, 7, "V01P003", "والقول الثالث في المساله انها صلاه المغرب"],
  [13, 7, "V01P002", "كلاما طويلا عن الصلاه الوسطي وهي صلاه العصر في قول الجمهور"],
  [14, 7, "V01P002", "وقال اخرون هي صلاه الصبح"],
  [15, 7, "V02P001", "باب في الجزء الثاني"],
  [21, 9, "المقدمه_P1", "مقدمه المحقق"],
  [22, 9, "P1", "اول الكتاب"],
  [23, 9, "P2", "ثاني صفحه"],
];
const books: Record<number, [string, string, string]> = {
  7: ["تفسير مثال", "مؤلف اول", "التفسير"],
  9: ["رساله في القراءات", "مؤلف ثان", "التجويد والقراءات"],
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
    meta.prepare("INSERT INTO book VALUES (?,?,?,?,?)").run(Number(id), title, author, category, 0);
  meta.close();
}
const opened = [
  new DatabaseSync(join(folder, "bm25_shamela.db"), { readOnly: true }),
  new DatabaseSync(join(folder, "meta.db"), { readOnly: true }),
];
const library = libraryReader(opened[0], opened[1]);
// closed first: Windows can't delete an open file
afterAll(() => {
  for (const database of opened) database.close();
  rmSync(folder, { recursive: true, force: true });
});

test("library: where a page is, from the library's labels", () => {
  expect(placeOf("V01P728")).toEqual({ part: "V01", volume: 1, page: 728, label: "" });
  expect(placeOf("P45")).toEqual({ part: "", volume: null, page: 45, label: "" });
  expect(placeOf("المقدمه_P3")).toEqual({ part: "المقدمه", volume: null, page: 3, label: "المقدمه" });
  expect(placeOf("")).toEqual({ part: "", volume: null, page: null, label: "" });
});

test("library: shelves, and books by shelf, by title or author in any spelling, and by id", () => {
  expect(library.shelves()).toEqual([
    { name: "التفسير", books: 1 },
    { name: "التجويد والقراءات", books: 1 },
  ]);
  expect(library.books({ category: "التفسير" }).map((b) => b.id)).toEqual([7]);
  expect(library.books({ query: "رسالة" }).map((b) => b.id)).toEqual([9]);
  expect(library.books({ query: "مؤلف" })).toHaveLength(2);
  expect(library.books({ ids: [9, 404, 7] }).map((b) => b.id)).toEqual([9, 7]);
});

test("library: a book's pages in page order, volumes by number, an introduction first", () => {
  const book = library.book(7)!;
  expect(book.title).toBe("تفسير مثال");
  expect(book.pages.map((p) => `${p.volume}:${p.page}`)).toEqual(["1:1", "1:2", "1:3", "2:1"]);
  expect(library.book(9)!.pages).toEqual([
    { volume: null, page: 1, label: "المقدمه" },
    { volume: null, page: 1, label: "" },
    { volume: null, page: 2, label: "" },
  ]);
  expect(library.book(404)).toBeNull();
});

test("library: a page reads on from the one before, without the words they share; where a passage is", () => {
  const page = library.page(7, 1)!;
  // page 2's first passage starts with the end of page 1's: left out
  expect(page.text).toBe(" وهي صلاه العصر في قول الجمهور وقال اخرون هي صلاه الصبح");
  // the next shares nothing with it: a space between
  expect(page.passages).toEqual([
    { id: 13, start: 0, end: 30 },
    { id: 14, start: 31, end: 55 },
  ]);
  expect(library.page(7, 0)!.text).toBe(passages[0][3]);
  expect(library.page(7, 9)).toBeNull();
  expect(library.passage(14)).toEqual({ book: 7, page: 1 });
  expect(library.passage(12)).toEqual({ book: 7, page: 2 });
  expect(library.passage(404)).toBeNull();
});

test("library: search in a book finds its pages, the words marked, in any spelling", () => {
  const hits = library.search(7, "صلاة العصر");
  expect(hits).toEqual([{ passage: 13, page: 1, snippet: expect.stringContaining("«صلاه العصر»") }]);
  expect(library.search(7, "الصلاة الوسطى").map((h) => h.page)).toEqual([0, 1]);
  expect(library.search(7, "لا يوجد")).toEqual([]);
  expect(library.search(7, "ا")).toEqual([]);
  expect(library.search(404, "صلاه")).toEqual([]);
});

test("library: routes as JSON; unknown things 404; no library 503", async () => {
  const at = (path: string, lib: Library | null = library) =>
    libraryRoute(new URL(`http://127.0.0.1:8787${path}`), lib);
  expect(at("/other")).toBeNull();
  expect(await at("/library/shelves")!.json()).toHaveLength(2);
  expect(await at(`/library/books?category=${encodeURIComponent("التفسير")}`)!.json()).toHaveLength(1);
  expect(await at("/library/books?ids=9,7")!.json()).toHaveLength(2);
  expect(at("/library/books?ids=9,x")!.status).toBe(404);
  expect((await at("/library/book/7")!.json()).pages).toHaveLength(4);
  expect((await at("/library/book/7/page/1")!.json()).passages).toHaveLength(2);
  expect(await at("/library/passage/14")!.json()).toEqual({ book: 7, page: 1 });
  expect(await at(`/library/book/7/search?q=${encodeURIComponent("صلاة الصبح")}`)!.json()).toHaveLength(1);
  for (const missing of [
    "/library/book/404",
    "/library/book/7/page/9",
    "/library/passage/404",
    "/library/nothing",
  ])
    expect(at(missing)!.status).toBe(404);
  expect(at("/library/shelves", null)!.status).toBe(503);
});
