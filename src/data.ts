// The data the reader is made from, fetched and built where it's used: from the checkout by tools/ (into
// app/ui/public/), and by the desktop app on its first launch (into its data folder: shell/electron/main.ts).
// Neither the Quran text nor its font is in the repository or the installers: the King Fahd Complex reserves
// its rights and grants free use, so each copy fetches them, checked against pinned checksums.
//
//   fetchQalun   the mushaf's text and font: the Complex's Qalun Uthmanic data, version 10 (2021-08-08), and
//                its Qalun font. Its own downloads are offline while its site is rebuilt ("coming soon",
//                December 2026), so they come from a GitHub mirror of that release, and each file must have
//                the checksum recorded here (its git blob id, the same in both known mirrors:
//                thetruetruth/quran-data-kfgqpc and ibnhazm/KFGQPC). A file that differs is refused: the text a
//                memorizer learns from must be exactly the Complex's.
//   buildQuran   that text as the one JSON file the page loads (QuranData).
//   fetchTimings a recitation's verse timings from mp3quran.net, checked against the mushaf.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeArabic, type QuranData } from "./quran.ts";
import type { Reciter, Timings } from "./recitation.ts";

const MIRROR = "https://raw.githubusercontent.com/thetruetruth/quran-data-kfgqpc/HEAD/qaloon";
const QALUN = [
  { path: "data/QaloonData_v10.json", blob: "b5822fe5c1089a4cb34c8ea55e5e2d5117a707b3" },
  { path: "font/qaloon.10.woff2", blob: "4a514458039d894399681c095184c58001b6412c" },
];
/** The two files fetchQalun puts in its folder. */
export const QALUN_TEXT = "QaloonData_v10.json";
export const QALUN_FONT = "qaloon.10.woff2";

/** Git's id for a file's content: sha1 of "blob <size>\0" and the bytes. */
const blobId = (bytes: Uint8Array) =>
  createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

/** Fetches the mushaf's text and font into `folder` (what's already there with the right checksum is kept). */
export async function fetchQalun(folder: string, say: (line: string) => void = () => {}): Promise<void> {
  mkdirSync(folder, { recursive: true });
  for (const { path, blob } of QALUN) {
    const file = join(folder, path.split("/").pop()!);
    if (existsSync(file) && blobId(readFileSync(file)) === blob) {
      say(`${path}: already here, checksum right`);
      continue;
    }
    const response = await fetch(`${MIRROR}/${path}`);
    if (!response.ok) throw new Error(`${path}: ${response.status} ${response.statusText}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const got = blobId(bytes);
    if (got !== blob) throw new Error(`${path}: checksum ${got}, expected ${blob}; not saved`);
    writeFileSync(file, bytes);
    say(`${path}: ${bytes.length.toLocaleString()} bytes, checksum right`);
  }
}

/**
 * The mushaf as the page loads it, from the Complex's text (`source`, QaloonData_v10.json) and Tanzil's
 * metadata (`tanzil`: data/tanzil, for the sura names and Meccan/Medinan).
 *
 * The mushaf is the riwaya of Qalun 'an Nafi' (the reading of Tunisia, Libya and parts of Mauritania). Its verse
 * numbers are the Madinan count (6,214 verses: Al-Fatiha's basmala isn't a verse, Al-Baqara has 285), and its
 * pages are those of the Complex's Qalun mushaf (604). The verses' letters and marks are copied as they are;
 * only the spaces change: the number at the end of each verse is taken off (the reader draws its own), and the
 * non-breaking space after a ۞ becomes a space.
 */
export function buildQuran(source: string, tanzil: string): QuranData {
  type Row = { jozz: number; page: string; sura_no: number; aya_no: number; aya_text: string };
  const rows = JSON.parse(readFileSync(source, "utf8").replace(/^﻿/, "")) as Row[];
  const fail = (message: string): never => {
    throw new Error(`${source}: ${message}`);
  };
  if (rows.length !== 6214) fail(`${rows.length} verses, expected 6214`);

  /** The verse without its number; the space after a ۞ an ordinary one. */
  const text = (row: Row): string => {
    const m = /^([\s\S]*) [٠-٩]+$/.exec(row.aya_text);
    if (!m) return fail(`${row.sura_no}:${row.aya_no} doesn't end with its number`);
    return m[1].replace(/ /g, " ");
  };

  /** A `QuranData.<name> = [ … ];` array from Tanzil's quran-data.js, read as JSON. */
  const metaArray = (name: string): unknown[] => {
    const js = readFileSync(join(tanzil, "quran-data.js"), "utf8");
    const start = js.indexOf(`QuranData.${name} = [`);
    if (start < 0) throw new Error(`quran-data.js: no ${name}`);
    const body = js.slice(js.indexOf("[", start), js.indexOf("];", start) + 1);
    const json = body
      .replace(/\/\/.*$/gm, "")
      // JS strings in either quote style ("Al-An'aam", 'البقرة') rewritten as JSON strings
      .replace(/"([^"]*)"|'([^']*)'/g, (_, d: string | undefined, s: string | undefined) =>
        JSON.stringify(d ?? s),
      )
      .replace(/,\s*([\]}])/g, "$1");
    return (JSON.parse(json) as unknown[]).filter((x) => Array.isArray(x) && x.length > 0);
  };

  // Verses in mushaf order, numbered without gaps within each sura
  const uthmani: string[] = [];
  const counts = Array.from({ length: 114 }, () => 0);
  rows.forEach((row, index) => {
    const previous = rows[index - 1];
    const next = previous?.sura_no === row.sura_no;
    const inOrder = next
      ? row.aya_no === previous!.aya_no + 1
      : row.aya_no === 1 && row.sura_no === (previous ? previous.sura_no + 1 : 1);
    if (!inOrder) fail(`verse ${row.sura_no}:${row.aya_no} out of order`);
    counts[row.sura_no - 1]++;
    uthmani.push(text(row));
  });

  type SuraRow = [number, number, number, number, string, string, string, string];
  let start = 0;
  const suras = (metaArray("Sura") as SuraRow[])
    .slice(0, 114)
    .map(([, , , , name, tname, ename, type], k) => {
      const sura = { start, ayas: counts[k], name, tname, ename, type };
      start += counts[k];
      return sura;
    });

  /** The first verse starting on each page, and of each juz' ("85-86": a verse running over two pages). */
  const firsts = (key: (row: Row) => number, total: number, what: string) =>
    Array.from({ length: total }, (_, k) => {
      const row = rows.find((r) => key(r) === k + 1) ?? fail(`no verse starts ${what} ${k + 1}`);
      return [row.sura_no, row.aya_no] as [number, number];
    });
  const pages = firsts((r) => Number(String(r.page).split(/[–-]/)[0]), 604, "page");
  const juz = firsts((r) => r.jozz, 30, "juz'");

  // The basmala, shown above every sura but At-Tawba (it isn't a verse in this count): its words as this
  // mushaf writes them, from 27:30, where they are part of a verse. Found by their letters, not typed.
  const basmalaLetters = normalizeArabic(
    readFileSync(join(tanzil, "quran-simple-clean.txt"), "utf8")
      .split("\n")
      .find((l) => l.startsWith("1|1|"))!
      .slice(4),
  );
  const inNaml = uthmani[suras[26].start + 29].split(" ");
  const basmala = inNaml.slice(-4).join(" ");
  if (normalizeArabic(basmala) !== basmalaLetters) fail("27:30 doesn't end with the basmala");

  return {
    source:
      "Riwaya of Qalun 'an Nafi': King Fahd Glorious Quran Printing Complex, Qalun Uthmanic data v10 (2021-08-08). Sura names: Tanzil (CC BY 3.0).",
    riwaya: "Qalun 'an Nafi'",
    basmala,
    suras,
    pages,
    juz,
    uthmani,
    simple: uthmani.map(normalizeArabic),
  };
}

/** How many of a reciter's timing requests to mp3quran run at once. */
const TIMING_REQUESTS = 6;

/**
 * A recitation's verse timings from mp3quran.net, each sura's timed verses exactly the mushaf's (a recording
 * timed by Hafs's numbering is refused). mp3quran's terms: "we allow any visitor or developer to copy any
 * material or use any link" (https://www.mp3quran.net/eng/privacy, "Copyrights").
 */
export async function fetchTimings(quran: QuranData, reciter: Reciter): Promise<Timings> {
  type Timing = { ayah: number; start_time: number; end_time: number };
  const suras: number[][] = [];
  // a few suras at a time: one after another, the 114 requests took about 30 s before the first verse played
  let next = 1;
  let failed = false;
  const worker = async () => {
    while (!failed && next <= 114) {
      const sura = next++;
      try {
        suras[sura - 1] = await timedSura(sura);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: TIMING_REQUESTS }, worker));
  return { id: reciter.id, read: reciter.read, suras };

  async function timedSura(sura: number): Promise<number[]> {
    const url = `https://www.mp3quran.net/api/v3/ayat_timing?surah=${sura}&read=${reciter.read}`;
    let rows: Timing[] | null = null;
    for (let attempt = 0; attempt < 3 && !rows; attempt++) {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${response.status}`);
        rows = (await response.json()) as Timing[];
      } catch (error) {
        if (attempt === 2) throw new Error(`${reciter.id} sura ${sura}: ${(error as Error).message}`);
        await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
    // verses 1…n, in order, exactly the mushaf's count (some lists open with a 0 entry: the basmala)
    const verses = rows!.filter((row) => row.ayah > 0).sort((a, b) => a.ayah - b.ayah);
    const expected = quran.suras[sura - 1].ayas;
    if (verses.length !== expected || verses.some((row, k) => row.ayah !== k + 1))
      throw new Error(
        `${reciter.id} sura ${sura}: ${verses.length} timed verses, the mushaf has ${expected}`,
      );
    return verses.flatMap((row) => [row.start_time, row.end_time]);
  }
}

/**
 * The desktop app's copy of the data (its data folder: shell/electron/main.ts), laid out as the page asks for
 * it, served beside the built page (src/server/site.ts `more`):
 *
 *   <folder>/kfgqpc/                  the Complex's files, as fetched
 *   <folder>/web/quran/quran.json     the mushaf (buildQuran)
 *   <folder>/web/fonts/qaloon.woff2   its font
 *   <folder>/web/recitations/<id>.json  a reciter's timings, fetched the first time the player needs them
 */
export function dataFolder(folder: string, tanzil: string) {
  const web = join(folder, "web");
  const quranFile = join(web, "quran", "quran.json");
  const fetching = new Map<string, Promise<void>>();
  return {
    web,
    quranFile,
    /** Whether the mushaf is here. */
    ready: () => existsSync(quranFile) && existsSync(join(web, "fonts", "qaloon.woff2")),
    /** Fetches the Complex's files, checks them, and builds the mushaf from them. */
    async prepare(say: (line: string) => void = () => {}) {
      const sources = join(folder, "kfgqpc");
      await fetchQalun(sources, say);
      const data = buildQuran(join(sources, QALUN_TEXT), tanzil);
      mkdirSync(join(web, "quran"), { recursive: true });
      mkdirSync(join(web, "fonts"), { recursive: true });
      writeFileSync(join(web, "fonts", "qaloon.woff2"), readFileSync(join(sources, QALUN_FONT)));
      writeFileSync(quranFile, JSON.stringify(data)); // last: its presence says the rest is there
    },
    /** A reciter's timings, fetched once (the player asks for /recitations/<id>.json): false when it can't be. */
    async timings(reciter: Reciter): Promise<boolean> {
      const file = join(web, "recitations", `${reciter.id}.json`);
      if (existsSync(file)) return true;
      let pending = fetching.get(reciter.id);
      if (!pending) {
        pending = (async () => {
          const quran = JSON.parse(readFileSync(quranFile, "utf8")) as QuranData;
          const timings = await fetchTimings(quran, reciter);
          mkdirSync(join(web, "recitations"), { recursive: true });
          writeFileSync(file, JSON.stringify(timings));
        })().finally(() => fetching.delete(reciter.id));
        fetching.set(reciter.id, pending);
      }
      try {
        await pending;
        return true;
      } catch {
        return false;
      }
    },
  };
}
