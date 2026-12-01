// `node tools/build-shamela-meta.ts <folder>`: builds meta.db beside the library's bm25_shamela.db (the
// Maktabati/shamela-bm25 index): each passage's book and place in it, and each book's title, author, category
// and size. The index's own columns besides the text aren't indexed, so without this, reading a passage's
// neighbours would scan all 23 GB. Takes a few minutes. (Ported from QAF's scripts/build_meta.py.)

import { existsSync, renameSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const folder = process.argv[2];
if (!folder || !existsSync(`${folder}/bm25_shamela.db`)) {
  console.error("usage: node tools/build-shamela-meta.ts <folder with bm25_shamela.db>");
  process.exit(1);
}
const source = new DatabaseSync(`${folder}/bm25_shamela.db`, { readOnly: true });
const temporary = `${folder}/meta.db.tmp`;
rmSync(temporary, { force: true });
const out = new DatabaseSync(temporary);
out.exec(`PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;
  CREATE TABLE chunk(rowid INTEGER PRIMARY KEY, book_id INT, page TEXT, seq INT);
  CREATE TABLE book(book_id INT PRIMARY KEY, title TEXT, author TEXT, category TEXT, n_chunks INT);`);

const insert = out.prepare("INSERT INTO chunk VALUES (?, ?, ?, ?)");
const books = new Map<number, { title: string; author: string; category: string; chunks: number }>();
const started = Date.now();
let count = 0;
out.exec("BEGIN");
// chunks_content: id, c0 text, c1 point_id, c2 book_id, c3 title, c4 author, c5 page, c6 category
for (const row of source.prepare("SELECT id, c2, c3, c4, c5, c6 FROM chunks_content ORDER BY id").iterate()) {
  const { id, c2, c3, c4, c5, c6 } = row as Record<string, string | number>;
  // the Quran's rows have no numeric book id: one book, -1
  const book = /^\d+$/.test(String(c2)) ? Number(c2) : -1;
  const known = books.get(book) ?? { title: String(c3), author: String(c4), category: String(c6), chunks: 0 };
  insert.run(id, book, c5, known.chunks);
  known.chunks++;
  books.set(book, known);
  if (++count % 500_000 === 0) {
    out.exec("COMMIT; BEGIN");
    console.log(`${count.toLocaleString()} passages, ${Math.round((Date.now() - started) / 1000)}s`);
  }
}
const addBook = out.prepare("INSERT INTO book VALUES (?, ?, ?, ?, ?)");
for (const [id, b] of books) addBook.run(id, b.title, b.author, b.category, b.chunks);
out.exec("COMMIT");
out.exec(
  "CREATE INDEX chunk_book_seq ON chunk(book_id, seq); CREATE INDEX chunk_book_page ON chunk(book_id, page);",
);
out.close();
renameSync(temporary, `${folder}/meta.db`);
console.log(
  `meta.db: ${count.toLocaleString()} passages, ${books.size.toLocaleString()} books, ${Math.round((Date.now() - started) / 1000)}s`,
);
