// `node tools/fetch-qalun.ts`: fetches the mushaf's text and font into data/kfgqpc/: the King Fahd Glorious
// Quran Printing Complex's Qalun Uthmanic data, version 10 (2021-08-08), and its Qalun font. The Complex's own
// developer downloads are offline while its site is rebuilt ("coming soon", December 2026), so these come from
// a GitHub mirror of that release, and each file must have the checksum recorded here (its git blob id, the
// same in both known mirrors: thetruetruth/quran-data-kfgqpc and ibnhazm/KFGQPC). A file that differs is
// refused: the text a memorizer learns from must be exactly the Complex's.
//
// The files aren't committed: the Complex reserves its rights, and grants free use, so each user fetches them.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const MIRROR = "https://raw.githubusercontent.com/thetruetruth/quran-data-kfgqpc/HEAD/qaloon";
const FILES = [
  { path: "data/QaloonData_v10.json", blob: "b5822fe5c1089a4cb34c8ea55e5e2d5117a707b3" },
  { path: "font/qaloon.10.woff2", blob: "4a514458039d894399681c095184c58001b6412c" },
];

const folder = new URL("../data/kfgqpc/", import.meta.url).pathname;
mkdirSync(folder, { recursive: true });

/** Git's id for a file's content: sha1 of "blob <size>\0" and the bytes. */
const blobId = (bytes: Uint8Array) =>
  createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

for (const { path, blob } of FILES) {
  const file = folder + path.split("/").pop();
  if (existsSync(file) && blobId(readFileSync(file)) === blob) {
    console.log(`${path}: already here, checksum right`);
    continue;
  }
  const response = await fetch(`${MIRROR}/${path}`);
  if (!response.ok) throw new Error(`${path}: ${response.status} ${response.statusText}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const got = blobId(bytes);
  if (got !== blob) throw new Error(`${path}: checksum ${got}, expected ${blob}; not saved`);
  writeFileSync(file, bytes);
  console.log(`${path}: ${bytes.length.toLocaleString()} bytes, checksum right`);
}
