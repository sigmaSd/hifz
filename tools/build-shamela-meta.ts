// `node tools/build-shamela-meta.ts <folder>`: builds meta.db beside the library's bm25_shamela.db (the
// Maktabati/shamela-bm25 index), by hand: src/shamela-meta.ts. The desktop app builds it itself when it sets
// the library up (src/library-setup.ts). Takes a few minutes.

import { existsSync } from "node:fs";
import { buildShamelaMeta } from "../src/shamela-meta.ts";

const folder = process.argv[2];
if (!folder || !existsSync(`${folder}/bm25_shamela.db`)) {
  console.error("usage: node tools/build-shamela-meta.ts <folder with bm25_shamela.db>");
  process.exit(1);
}
const started = Date.now();
const { passages, books } = buildShamelaMeta(folder, (done, total) =>
  console.log(
    `${done.toLocaleString()} of ${total.toLocaleString()} passages, ${Math.round((Date.now() - started) / 1000)}s`,
  ),
);
console.log(
  `meta.db: ${passages.toLocaleString()} passages, ${books.toLocaleString()} books, ${Math.round((Date.now() - started) / 1000)}s`,
);
