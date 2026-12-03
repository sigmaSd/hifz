// The classical library's original text, as the books write it (ى, the hamzas, ة, full vowel marks), for the
// Library to show in place of the search index's normalized copy (bm25_shamela.db keeps only that: الي for
// إلى). It comes from the Maktabati/shamela-vectors dataset, the same 11.5 million passages, pinned to one
// revision: of its 96 Parquet files only two columns are fetched, each passage's id and text (5.7 GB of
// 43: the rest is embedding vectors).
//
// Each passage is matched to the local one with the same id (bm25_shamela.db's point_id) and kept only when
// their letters agree (a fingerprint of the letters alone, the normalization undone on both sides); a local
// id can repeat, so the fingerprint also says which. It's stored zstd-compressed by the local passage's
// rowid in original.db, which takes its name only once every file is in; the files done are recorded, so a
// stopped run goes on from there. Runs in a process of its own (app/shamela-original.ts): the matching is
// synchronous SQLite work over the 23 GB index.
//
//   original-ids.db   while it runs: each local passage's id, rowid and fingerprint (one scan of the index)
//   original.db.tmp   the passages fetched so far, and the files done
//   original.db       the end: passage(local, text), indexed by the local rowid
//
// Each file's passages are appended (they belong to books all over the index: written in place by rowid, each
// file touched pages all over a growing database, and its journal grew to hundreds of MB a file); the index
// is built once, at the end.

import { createHash } from "node:crypto";
import { existsSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { normalizeShamela } from "./shamela.ts";

/** The dataset's files, at a pinned revision, and about how much the two columns weigh in all. */
export const SHAMELA_ORIGINAL = {
  base: "https://huggingface.co/datasets/Maktabati/shamela-vectors/resolve/f159e4f757171f9b61cbf6901cd7faa2f4e6274e/",
  files: Array.from({ length: 96 }, (_, n) => `shamela-${String(n).padStart(5, "0")}.parquet`),
  download: 5_700_000_000,
  /** original.db once built, about: each passage compressed on its own (93 MB a file, measured). */
  size: 9_000_000_000,
  page: "https://huggingface.co/datasets/Maktabati/shamela-vectors",
};

/** A passage's letters alone, normalized as the index stores them, hashed: equal when the two agree. */
export function fingerprint(text: string): string {
  const letters = normalizeShamela(text)
    .replace(/ـ/g, "") // the stretching mark (هـ): the index keeps it, not always
    .replace(/[^\p{L}\p{N}]/gu, "");
  return createHash("sha1").update(letters).digest("base64").slice(0, 12);
}

/** The original text of a local passage, when it's been fetched. */
export function originalReader(db: DatabaseSync): (rowid: number) => string | null {
  const get = db.prepare("SELECT text FROM passage WHERE local = ? LIMIT 1");
  return (rowid) => {
    const row = get.get(rowid) as { text: Uint8Array } | undefined;
    return row ? zstdDecompressSync(row.text).toString("utf8") : null;
  };
}

export type OriginalProgress = { phase: "prepare" | "download"; done: number; total: number };

/** Builds <folder>/original.db, resuming what's done: `read` gives a file's passages (id and text). */
export async function buildOriginal(
  folder: string,
  read: (file: string) => Promise<{ id: string; text: string }[]>,
  files: string[] = SHAMELA_ORIGINAL.files,
  progress: (report: OriginalProgress) => void = () => {},
): Promise<{ kept: number; files: number }> {
  const ids = prepareIds(folder, progress);
  const temporary = join(folder, "original.db.tmp");
  const out = new DatabaseSync(temporary);
  out.exec(`PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS passage(local INTEGER, text BLOB);
    CREATE TABLE IF NOT EXISTS done(file TEXT PRIMARY KEY, kept INT)`);
  const doneFiles = new Set(
    (out.prepare("SELECT file FROM done").all() as { file: string }[]).map((row) => row.file),
  );
  const candidates = ids.prepare("SELECT rowid_local AS rowid, print FROM point WHERE uuid = ?");
  const insert = out.prepare("INSERT INTO passage VALUES (?, ?)");
  const finished = out.prepare("INSERT OR REPLACE INTO done VALUES (?, ?)");
  let kept = 0;
  // the next file is fetched while one is matched (the matching is synchronous: the fetch goes on meanwhile)
  const todo = files.filter((file) => !doneFiles.has(file));
  const fetching = new Map<string, Promise<{ id: string; text: string }[]>>();
  const fetch = (file: string | undefined) => {
    if (!file || fetching.has(file)) return;
    const pending = read(file);
    pending.catch(() => {}); // awaited when its turn comes: its failure is said then
    fetching.set(file, pending);
  };
  try {
    for (const [n, file] of files.entries()) {
      progress({ phase: "download", done: n, total: files.length });
      if (doneFiles.has(file)) continue;
      fetch(file);
      fetch(todo[todo.indexOf(file) + 1]);
      const passages = await fetching.get(file)!;
      fetching.delete(file);
      let here = 0;
      out.exec("BEGIN");
      for (const { id, text } of passages) {
        const local = candidates.all(String(id)) as { rowid: number; print: string }[];
        if (local.length === 0) continue;
        const print = fingerprint(text);
        for (const match of local.filter((row) => row.print === print)) {
          insert.run(match.rowid, zstdCompressSync(Buffer.from(text, "utf8")));
          here++;
        }
      }
      finished.run(file, here);
      out.exec("COMMIT");
      kept += here;
    }
    progress({ phase: "download", done: files.length, total: files.length });
    // passages stored by an earlier version (hifz 0.1.4, in place by rowid): moved over, appended
    if (out.prepare("SELECT 1 FROM sqlite_master WHERE name = 'original'").get())
      out.exec("INSERT INTO passage SELECT rowid, text FROM original; DROP TABLE original");
    // the index, once: a sort of small keys
    out.exec("CREATE INDEX IF NOT EXISTS passage_local ON passage(local)");
  } finally {
    // closed however it ends: Windows can't rename (or delete) an open file, and a stopped run goes on later
    out.close();
    ids.close();
  }
  renameSync(temporary, join(folder, "original.db"));
  rmSync(join(folder, "original-ids.db"), { force: true });
  return { kept, files: files.length };
}

/** original-ids.db: each local passage's id, rowid and fingerprint, from one scan of the index (kept for a resume). */
function prepareIds(folder: string, progress: (report: OriginalProgress) => void): DatabaseSync {
  const path = join(folder, "original-ids.db");
  if (existsSync(path)) {
    const ready = new DatabaseSync(path);
    const complete = ready.prepare("SELECT 1 FROM sqlite_master WHERE name = 'point_uuid'").get();
    if (complete) return ready;
    ready.close();
    rmSync(path);
  }
  const source = new DatabaseSync(join(folder, "bm25_shamela.db"), { readOnly: true });
  const total = Number((source.prepare("SELECT max(id) AS n FROM chunks_content").get() as { n: number }).n);
  const ids = new DatabaseSync(path);
  ids.exec(`PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;
    CREATE TABLE point(uuid TEXT, rowid_local INTEGER, print TEXT)`);
  const add = ids.prepare("INSERT INTO point VALUES (?, ?, ?)");
  let count = 0;
  ids.exec("BEGIN");
  // chunks_content: id, c0 the normalized text, c1 the point id
  for (const row of source.prepare("SELECT id, c0, c1 FROM chunks_content").iterate()) {
    const { id, c0, c1 } = row as { id: number; c0: string; c1: string };
    add.run(String(c1), id, fingerprint(String(c0)));
    if (++count % 200_000 === 0) {
      ids.exec("COMMIT; BEGIN");
      progress({ phase: "prepare", done: count, total });
    }
  }
  ids.exec("COMMIT");
  ids.exec("CREATE INDEX point_uuid ON point(uuid)"); // last: its presence says the scan is whole
  source.close();
  progress({ phase: "prepare", done: total, total });
  return ids;
}
