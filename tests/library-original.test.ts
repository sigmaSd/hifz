// The books' own spelling (src/library-original.ts): passages matched to the local ones by id and checked by
// their letters (an id that repeats locally goes to the one whose letters agree; a text that doesn't agree is
// left out), a stopped run going on from the files done, and the Library's pages shown in it when a page has
// it whole. The text is made-up commentary, not scripture.

import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, expect, test } from "vite-plus/test";
import { buildOriginal, fingerprint } from "../src/library-original.ts";
import { libraryReader } from "../src/library.ts";
import { findQuote, normalizeShamela } from "../src/shamela.ts";

const folder = mkdtempSync(join(tmpdir(), "hifz-original-"));

// [rowid, point id, page, the book's own spelling]; the index keeps it normalized
const passages: [number, string, string, string][] = [
  [1, "a", "P1", "قَالَ الْمُصَنِّفُ فِي أَوَّلِ كِتَابِهِ: إِلَى طَالِبِ الْعِلْمِ"],
  [2, "b", "P1", "وَهَذِهِ رِسَالَةٌ صَغِيرَةٌ فِي الْأَدَبِ"],
  [3, "c", "P2", "ثُمَّ قَالَ: وَالْكِتَابَةُ عَلَى قِسْمَيْنِ"],
  // the same id twice in the index, two different passages (as the real index has)
  [4, "d", "P2", "فَالْأَوَّلُ مَا يُكْتَبُ بِالْيَدِ"],
  [5, "d", "P3", "وَالثَّانِي مَا يُحْفَظُ فِي الصَّدْرِ"],
  [6, "e", "P3", "انْتَهَى الْكَلَامُ"],
];
{
  const fts = new DatabaseSync(join(folder, "bm25_shamela.db"));
  fts.exec(`CREATE VIRTUAL TABLE chunks USING fts5(text_norm, point_id UNINDEXED, book_id UNINDEXED,
    title UNINDEXED, author UNINDEXED, page UNINDEXED, category_ar UNINDEXED, tokenize = 'unicode61')`);
  const add = fts.prepare(
    "INSERT INTO chunks(rowid, text_norm, point_id, book_id, title, author, page, category_ar) VALUES (?,?,?,?,?,?,?,?)",
  );
  for (const [rowid, id, page, text] of passages)
    add.run(rowid, normalizeShamela(text), id, "3", "رساله", "مؤلف", page, "الادب");
  fts.close();
  const meta = new DatabaseSync(join(folder, "meta.db"));
  meta.exec(`CREATE TABLE chunk(rowid INTEGER PRIMARY KEY, book_id INT, page TEXT, seq INT);
    CREATE TABLE book(book_id INT PRIMARY KEY, title TEXT, author TEXT, category TEXT, n_chunks INT);`);
  for (const [rowid, , page] of passages)
    meta.prepare("INSERT INTO chunk VALUES (?,?,?,?)").run(rowid, 3, page, rowid - 1);
  meta.prepare("INSERT INTO book VALUES (?,?,?,?,?)").run(3, "رساله", "مؤلف", "الادب", passages.length);
  meta.close();
}
afterAll(() => rmSync(folder, { recursive: true, force: true }));

// the dataset's two files: a passage per id, the second "d" one, and "e" with other words than the index's
const files: Record<string, { id: string; text: string }[]> = {
  "one.parquet": [
    { id: "a", text: passages[0][3] },
    { id: "b", text: passages[1][3] },
    { id: "c", text: passages[2][3] },
  ],
  "two.parquet": [
    { id: "d", text: passages[4][3] },
    { id: "e", text: "كَلَامٌ آخَرُ لَيْسَ هُوَ" },
    { id: "z", text: "لَا يُوجَدُ هُنَا" },
  ],
};

test("original: the letters alone decide, the normalization and the stretching mark undone", () => {
  expect(fingerprint("إِلَى")).toBe(fingerprint("الي"));
  expect(fingerprint("هـ - ٢٠٢٢ م ")).toBe(fingerprint("ه - ٢٠٢٢ م"));
  expect(fingerprint("الي")).not.toBe(fingerprint("الا"));
});

test("original: matched by id and letters, a stopped run going on from the files done", async () => {
  const asked: string[] = [];
  // the second file fails: the first is kept
  await expect(
    buildOriginal(
      folder,
      async (file) => {
        asked.push(file);
        if (file === "two.parquet") throw new Error("connection lost");
        return files[file];
      },
      Object.keys(files),
    ),
  ).rejects.toThrow("connection lost");
  const reports: string[] = [];
  const result = await buildOriginal(
    folder,
    async (file) => {
      asked.push(file);
      return files[file];
    },
    Object.keys(files),
    (report) => reports.push(`${report.phase} ${report.done}/${report.total}`),
  );
  expect(asked).toEqual(["one.parquet", "two.parquet", "two.parquet"]);
  expect(result).toEqual({ kept: 1, files: 2 }); // this run: "d" (on its second local passage)
  expect(reports.at(-1)).toBe("download 2/2");

  const opened = ["bm25_shamela.db", "meta.db", "original.db"].map(
    (file) => new DatabaseSync(join(folder, file), { readOnly: true }),
  );
  const reader = libraryReader(opened[0], opened[1], opened[2]);
  // page 1: both passages have their own spelling
  const first = reader.page(3, 0)!;
  expect(first.original).toBe(true);
  expect(first.text).toBe(`${passages[0][3]} ${passages[1][3]}`);
  // a quote in the index's spelling finds its words in the book's own
  const [start, end] = findQuote(first.text, "الي طالب العلم")!;
  expect(first.text.slice(start, end)).toBe("إِلَى طَالِبِ الْعِلْمِ");
  // page 2: its "d" passage (rowid 4) wasn't kept (its letters are rowid 5's): the index's spelling
  expect(reader.page(3, 1)!.original).toBe(false);
  expect(reader.page(3, 1)!.text).toBe(
    `${normalizeShamela(passages[2][3])} ${normalizeShamela(passages[3][3])}`,
  );
  // page 3: "e" didn't agree, so not kept either
  expect(reader.page(3, 2)!.original).toBe(false);
  for (const database of opened) database.close(); // Windows can't delete an open file
});

test("original: a download half done by hifz 0.1.4 (passages stored in place by rowid) is finished, nothing lost", async () => {
  const half = join(folder, "half");
  mkdirSync(half);
  for (const file of ["bm25_shamela.db", "meta.db"]) copyFileSync(join(folder, file), join(half, file));
  // the old layout: original(rowid, text), the first file done
  const old = new DatabaseSync(join(half, "original.db.tmp"));
  old.exec(`CREATE TABLE original(rowid INTEGER PRIMARY KEY, text BLOB);
    CREATE TABLE done(file TEXT PRIMARY KEY, kept INT)`);
  const { zstdCompressSync } = await import("node:zlib");
  for (const n of [0, 1, 2])
    old
      .prepare("INSERT INTO original VALUES (?, ?)")
      .run(n + 1, zstdCompressSync(Buffer.from(passages[n][3])));
  old.prepare("INSERT INTO done VALUES (?, ?)").run("one.parquet", 3);
  old.close();
  const asked: string[] = [];
  await buildOriginal(half, async (file) => (asked.push(file), files[file]), Object.keys(files));
  expect(asked).toEqual(["two.parquet"]);
  const opened = ["bm25_shamela.db", "meta.db", "original.db"].map(
    (file) => new DatabaseSync(join(half, file), { readOnly: true }),
  );
  const reader = libraryReader(opened[0], opened[1], opened[2]);
  expect(reader.page(3, 0)!.text).toBe(`${passages[0][3]} ${passages[1][3]}`);
  expect(opened[2].prepare("SELECT count(*) AS n FROM passage").get()).toEqual({ n: 4 });
  for (const database of opened) database.close();
});
