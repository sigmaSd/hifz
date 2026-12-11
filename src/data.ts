// The data the reader is made from, fetched and built where it's used: from the checkout by tools/ (into
// app/ui/public/), and by the desktop app on its first launch (into its data folder: shell/electron/main.ts).
// Neither the Quran text nor its font is in the repository or the installers: the King Fahd Complex reserves
// its rights and grants free use, so each copy fetches them, checked against a pinned checksum.
//
//   fetchQalun   the mushaf: the Complex's Qalun package, version 3.0 (qalun-3.0.zip, from its own site, the
//                checksum its download page gives): its font, and a Word file with the whole text laid out as
//                its Madinah Qalun mushaf is printed, page by page and line by line. A file that differs is
//                refused: the text a memorizer learns from must be exactly the Complex's.
//   buildQuran   that text as the one JSON file the page loads (QuranData): the verses, the pages, each page's
//                printed lines.
//   qalunFont    its font, to serve beside it.
//   fetchTimings a recitation's verse timings from mp3quran.net, checked against the mushaf.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeArabic, type PageLine, type QuranData } from "./quran.ts";
import type { Reciter, Timings } from "./recitation.ts";
import { unzip } from "./zip.ts";

/** The Complex's Qalun package: https://qurancomplex.gov.sa/fonts/qalun ("رواية قالون عن نافع المدني"). */
const QALUN = {
  url: "https://qurancomplex.gov.sa/files/fonts/qalun-3.0.zip",
  sha256: "db8b4aa65797431af98fed3cfb5ed9b402c2f6adef3dbf631dc277f9e7884bae",
};
/** The file fetchQalun puts in its folder, as fetched. */
export const QALUN_ZIP = "qalun-3.0.zip";
/** What the built mushaf was made from and how: a copy built otherwise is built again (dataFolder). */
const BUILD = `${QALUN.sha256} lines-1`;

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Fetches the Complex's Qalun package into `folder` (kept if it's already there with the right checksum). */
export async function fetchQalun(folder: string, say: (line: string) => void = () => {}): Promise<void> {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, QALUN_ZIP);
  if (existsSync(file) && sha256(readFileSync(file)) === QALUN.sha256) {
    say(`${QALUN_ZIP}: already here, checksum right`);
    return;
  }
  const response = await fetch(QALUN.url);
  if (!response.ok) throw new Error(`${QALUN.url}: ${response.status} ${response.statusText}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const got = sha256(bytes);
  if (got !== QALUN.sha256)
    throw new Error(`${QALUN_ZIP}: checksum ${got}, expected ${QALUN.sha256}; not saved`);
  writeFileSync(file, bytes);
  say(`${QALUN_ZIP}: ${bytes.length.toLocaleString()} bytes, checksum right`);
}

/** The package's one file ending in `ext`. */
function packaged(zip: string, ext: string): Uint8Array {
  const found = [...unzip(readFileSync(zip))].filter(([name]) => name.endsWith(ext));
  if (found.length !== 1) throw new Error(`${zip}: ${found.length} ${ext} files, expected 1`);
  return found[0][1];
}

/** The mushaf's font, from the package. */
export const qalunFont = (zip: string): Uint8Array => packaged(zip, ".ttf");

/**
 * Where a juz' starts, [sura, aya]. The Word file doesn't say: these are the starts in the Complex's earlier
 * Qalun data (v10, 2021: its "jozz" column), but for the two that 3.0 moves with its hizb signs (۞): the 20th
 * from 27:58 to 27:61, the 22nd from 33:31 to 33:28. Checked against the text: each starts a sura, or with ۞.
 */
const JUZ: [number, number][] = [
  [1, 1],
  [2, 141],
  [2, 251],
  [3, 91],
  [4, 24],
  [4, 147],
  [5, 84],
  [6, 112],
  [7, 87],
  [8, 41],
  [9, 94],
  [11, 6],
  [12, 53],
  [15, 1],
  [17, 1],
  [18, 74],
  [21, 1],
  [23, 1],
  [25, 21],
  [27, 61],
  [29, 46],
  [33, 28],
  [36, 27],
  [39, 31],
  [41, 46],
  [46, 1],
  [51, 31],
  [58, 1],
  [67, 1],
  [78, 1],
];

/** A Word file's text, page by page, line by line: a page break, a line break or a paragraph's end closes a
 *  line; empty lines left out. */
function wordPages(xml: string): string[][] {
  const body = xml.slice(xml.indexOf("<w:body>"));
  const entity: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  const pages: string[][] = [[]];
  let line = "";
  const close = () => {
    if (line.trim()) pages.at(-1)!.push(line);
    line = "";
  };
  for (const [tag, text] of body.matchAll(
    /<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:br w:type="page"\/>|<w:br\/>|<\/w:p>|<w:tab\/>/g,
  )) {
    if (text !== undefined) line += text.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => entity[e]);
    else if (tag === "<w:tab/>") line += " ";
    else {
      close();
      if (tag.includes("page")) pages.push([]);
    }
  }
  close();
  return pages;
}

/**
 * The mushaf as the page loads it, from the Complex's package (`zip`, qalun-3.0.zip: its Word file) and
 * Tanzil's metadata (`tanzil`: data/tanzil, for the sura names and Meccan/Medinan).
 *
 * The mushaf is the riwaya of Qalun 'an Nafi' (the reading of Tunisia, Libya and parts of Mauritania), as the
 * Complex prints it: 604 pages of 15 lines (8 on the first two). Its verse numbers are the Madinan count (6,214
 * verses: Al-Fatiha's basmala isn't a verse, Al-Baqara has 285). The Word file has each printed line on a line
 * of its own: a sura's heading, the basmala, or verses, each ending with its number (۝ and the digits). The
 * verses' letters and marks are copied as they are; only the spaces change: the lines are joined with one, the
 * numbers taken off (the reader draws its own), and a non-breaking space (after a ۞) becomes an ordinary one.
 */
export function buildQuran(zip: string, tanzil: string): QuranData {
  const fail = (message: string): never => {
    throw new Error(`${zip}: ${message}`);
  };
  const docx = unzip(packaged(zip, ".docx"));
  const xml = new TextDecoder().decode(docx.get("word/document.xml") ?? fail("no word/document.xml"));
  const printed = wordPages(xml);
  if (printed.length !== 604) fail(`${printed.length} pages, expected 604`);
  printed.forEach((p, k) => {
    if (p.length !== (k < 2 ? 8 : 15))
      fail(`page ${k + 1} has ${p.length} lines, expected ${k < 2 ? 8 : 15}`);
  });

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

  // The basmala's letters (Tanzil's 1:1), to know its lines by
  const basmalaLetters = normalizeArabic(
    readFileSync(join(tanzil, "quran-simple-clean.txt"), "utf8")
      .split("\n")
      .find((l) => l.startsWith("1|1|"))!
      .slice(4),
  );

  // The lines read in order: each sura's heading ("سُورَةُ" and its name) opens it, the basmala follows (but
  // for At-Tawba), then its verses, each closed by its number.
  const uthmani: string[] = [];
  const counts: number[] = [];
  const lines: PageLine[][] = [];
  const pageStarts: [number, number][] = [];
  let words: string[] = [];
  let sura = 0;
  printed.forEach((page, p) => {
    const out: PageLine[] = [];
    page.forEach((line, k) => {
      const where = `page ${p + 1} line ${k + 1}`;
      if (line.trim().startsWith("سُورَةُ ") && !line.includes("۝")) {
        if (words.length) fail(`${where}: a sura's heading inside verse ${sura}:${counts[sura - 1] + 1}`);
        sura++;
        counts.push(0);
        out.push({ sura });
        return;
      }
      const previous = out.at(-1) ?? lines.at(-1)?.at(-1);
      if (typeof previous === "object" && !Array.isArray(previous) && sura !== 9) {
        if (normalizeArabic(line) !== basmalaLetters)
          fail(`${where}: not the basmala after sura ${sura}'s heading`);
        out.push("basmala");
        return;
      }
      if (!sura) fail(`${where}: verses before the first sura's heading`);
      out.push([uthmani.length, words.length]);
      let any = false;
      for (const [, text, number] of line.matchAll(/([^۝]*)(?:۝([٠-٩]+))?/g)) {
        const more = text.split(/[  ]+/).filter(Boolean);
        // the first verse starting on this page (one can run over from the page before)
        if (more.length && !words.length) pageStarts[p] ??= [sura, counts[sura - 1] + 1];
        if (more.length) any = true;
        words.push(...more);
        if (number === undefined) continue;
        const aya = Number(number.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
        if (aya !== counts[sura - 1] + 1)
          fail(`${where}: verse ${sura}:${aya}, expected ${counts[sura - 1] + 1}`);
        if (!words.length) fail(`${where}: verse ${sura}:${aya} has no words`);
        uthmani.push(words.join(" "));
        counts[sura - 1]++;
        words = [];
        // the next line starts with the next verse
      }
      if (!any) fail(`${where}: a line without words`);
    });
    lines.push(out);
  });
  if (words.length) fail("the text ends inside a verse");
  if (sura !== 114) fail(`${sura} suras, expected 114`);
  if (uthmani.length !== 6214) fail(`${uthmani.length} verses, expected 6214`);

  type SuraRow = [number, number, number, number, string, string, string, string];
  let start = 0;
  const suras = (metaArray("Sura") as SuraRow[])
    .slice(0, 114)
    .map(([, , , , name, tname, ename, type], k) => {
      const sura = { start, ayas: counts[k], name, tname, ename, type };
      start += counts[k];
      return sura;
    });

  const pages = Array.from(
    { length: 604 },
    (_, k) => pageStarts[k] ?? fail(`no verse starts on page ${k + 1}`),
  );
  for (const [s, a] of JUZ) {
    const ok =
      s <= 114 && a <= counts[s - 1] && (a === 1 || uthmani[suras[s - 1].start + a - 1].startsWith("۞"));
    if (!ok) fail(`a juz' starts at ${s}:${a}, but that verse isn't a sura's first and has no ۞`);
  }

  // The basmala, shown above every sura but At-Tawba (it isn't a verse in this count): its words as this
  // mushaf writes them, from 27:30, where they are part of a verse.
  const inNaml = uthmani[suras[26].start + 29].split(" ");
  const basmala = inNaml.slice(-4).join(" ");
  if (normalizeArabic(basmala) !== basmalaLetters) fail("27:30 doesn't end with the basmala");

  return {
    source:
      "Riwaya of Qalun 'an Nafi': King Fahd Glorious Quran Printing Complex, Qalun package 3.0 (its Word file: the text and the printed lines). Sura names: Tanzil (CC BY 3.0).",
    riwaya: "Qalun 'an Nafi'",
    basmala,
    suras,
    pages,
    juz: JUZ,
    lines,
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
 *   <folder>/kfgqpc/                  the Complex's package, as fetched
 *   <folder>/web/quran/quran.json     the mushaf (buildQuran)
 *   <folder>/web/quran/built          what it was built from (BUILD): an older copy is built again
 *   <folder>/web/fonts/qalun.ttf      its font
 *   <folder>/web/recitations/<id>.json  a reciter's timings, fetched the first time the player needs them
 */
export function dataFolder(folder: string, tanzil: string) {
  const web = join(folder, "web");
  const quranFile = join(web, "quran", "quran.json");
  const fetching = new Map<string, Promise<void>>();
  return {
    web,
    quranFile,
    /** Whether the mushaf is here, built as this version builds it (one from an earlier version: not). */
    ready: () => {
      try {
        return readFileSync(join(web, "quran", "built"), "utf8") === BUILD;
      } catch {
        return false;
      }
    },
    /** Fetches the Complex's package, checks it, and builds the mushaf from it. */
    async prepare(say: (line: string) => void = () => {}) {
      const sources = join(folder, "kfgqpc");
      await fetchQalun(sources, say);
      const zip = join(sources, QALUN_ZIP);
      const data = buildQuran(zip, tanzil);
      mkdirSync(join(web, "quran"), { recursive: true });
      mkdirSync(join(web, "fonts"), { recursive: true });
      writeFileSync(join(web, "fonts", "qalun.ttf"), qalunFont(zip));
      writeFileSync(quranFile, JSON.stringify(data));
      writeFileSync(join(web, "quran", "built"), BUILD); // last: it says the rest is there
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
