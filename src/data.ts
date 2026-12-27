// The data the reader is made from, fetched and built where it's used: from the checkout by tools/ (into
// app/ui/public/), and by the desktop app (into its data folder: shell/electron/main.ts), each riwaya the first
// time it's read (src/riwayat.ts: which there are, and where each one's package is). Neither the Quran text
// nor its font is in the repository or the desktop installers: the King Fahd Complex reserves its rights and
// grants free use, so each copy fetches them, checked against a pinned checksum.
//
//   fetchPackage  a riwaya's mushaf: the Complex's package for it (qalun-3.0.zip, hafs-3.0.zip, from its own
//                 site, the checksum its download page gives): its font, and a Word file with the whole text
//                 laid out as its Madinah mushaf is printed, page by page and line by line. A file that
//                 differs is refused: the text a memorizer learns from must be exactly the Complex's.
//   buildQuran    that text as the one JSON file the page loads (QuranData): the verses, the pages, each
//                 page's printed lines.
//   packageFont   its font, to serve beside it.
//   fetchTimings  a recitation's verse timings from mp3quran.net, checked against its riwaya's mushaf.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeArabic, type PageLine, type QuranData } from "./quran.ts";
import type { Reciter, Timings } from "./recitation.ts";
import { riwayaOf, type Riwaya } from "./riwayat.ts";
import { inTodaysSpelling } from "./today.ts";
import { unzip } from "./zip.ts";

/** The file fetchPackage puts in its folder, as fetched: the package's own name (qalun-3.0.zip). */
export const packageFile = (riwaya: Riwaya): string =>
  riwaya.package.url.slice(riwaya.package.url.lastIndexOf("/") + 1);
/** What a riwaya's built mushaf was made from and how: a copy built otherwise is built again (dataFolder). */
const built = (riwaya: Riwaya) => `${riwaya.package.sha256} lines-2 today-1`;

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Fetches a riwaya's package into `folder` (kept if it's already there with the right checksum). */
export async function fetchPackage(
  riwaya: Riwaya,
  folder: string,
  say: (line: string) => void = () => {},
): Promise<void> {
  mkdirSync(folder, { recursive: true });
  const name = packageFile(riwaya);
  const file = join(folder, name);
  const { url, sha256: expected } = riwaya.package;
  if (existsSync(file) && sha256(readFileSync(file)) === expected) {
    say(`${name}: already here, checksum right`);
    return;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const got = sha256(bytes);
  if (got !== expected) throw new Error(`${name}: checksum ${got}, expected ${expected}; not saved`);
  writeFileSync(file, bytes);
  say(`${name}: ${bytes.length.toLocaleString()} bytes, checksum right`);
}

/** The package's one file ending in `ext`. */
function packaged(zip: string, ext: string): Uint8Array {
  const found = [...unzip(readFileSync(zip))].filter(([name]) => name.endsWith(ext));
  if (found.length !== 1) throw new Error(`${zip}: ${found.length} ${ext} files, expected 1`);
  return found[0][1];
}

/** The mushaf's font, from the package. */
export const packageFont = (zip: string): Uint8Array => packaged(zip, ".ttf");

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
 * A riwaya's mushaf as the page loads it, from the Complex's package for it (`zip`, qalun-3.0.zip: its Word
 * file) and Tanzil's (`tanzil`: data/tanzil): its metadata, for the sura names and Meccan/Medinan, and its text
 * in today's spelling, for the search.
 *
 * The Complex prints each riwaya's Madinah mushaf in 604 pages of 15 lines (8 on the first two), numbered by
 * the riwaya's count (Qalun's the Madinan, 6,214 verses: Al-Fatiha's basmala isn't a verse, Al-Baqara has 285;
 * Hafs's the Kufan, 6,236: Al-Fatiha's basmala is its first verse). The Word file has each printed line on a
 * line of its own: a sura's heading, the basmala, or verses, each ending with its number (۝ and the digits);
 * a basmala with a number is a verse, like any line of verses. The verses' letters and marks are copied as they
 * are; only the spaces change: the lines are joined with one, the numbers taken off (the reader draws its own),
 * and a non-breaking space (after a ۞) becomes an ordinary one.
 */
export function buildQuran(riwaya: Riwaya, zip: string, tanzil: string): QuranData {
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
  const todays = readFileSync(join(tanzil, "quran-simple-clean.txt"), "utf8");
  const basmalaLetters = normalizeArabic(
    todays
      .split("\n")
      .find((l) => l.startsWith("1|1|"))!
      .slice(4),
  );

  // The lines read in order: each sura's heading ("سُورَةُ" and its name) opens it, the basmala follows (but
  // for At-Tawba; numbered, it's the sura's first verse), then its verses, each closed by its number.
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
      if (typeof previous === "object" && !Array.isArray(previous) && sura !== 9 && !line.includes("۝")) {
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
  if (uthmani.length !== riwaya.count.verses)
    fail(`${uthmani.length} verses, expected ${riwaya.count.verses} (the ${riwaya.count.name} count)`);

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
  if (riwaya.juz.length !== 30) fail(`${riwaya.juz.length} juz' starts, expected 30`);
  for (const [s, a] of riwaya.juz) {
    const ok =
      s <= 114 && a <= counts[s - 1] && (a === 1 || uthmani[suras[s - 1].start + a - 1].startsWith("۞"));
    if (!ok) fail(`a juz' starts at ${s}:${a}, but that verse isn't a sura's first and has no ۞`);
  }

  // The basmala, shown above every sura but At-Tawba (and Al-Fatiha where it's that sura's first verse): its
  // words as this mushaf writes them, from 27:30, where they are part of a verse.
  const inNaml = uthmani[suras[26].start + 29].split(" ");
  const basmala = inNaml.slice(-4).join(" ");
  if (normalizeArabic(basmala) !== basmalaLetters) fail("27:30 doesn't end with the basmala");

  const simple = uthmani.map(normalizeArabic);
  return {
    source: `Riwaya of ${riwaya.name.en}: King Fahd Glorious Quran Printing Complex, ${packageFile(riwaya)} (its Word file: the text and the printed lines). Sura names, and the words in today's spelling (searched, not shown): Tanzil Project, tanzil.net (CC BY 3.0).`,
    riwaya: riwaya.id,
    basmala,
    suras,
    pages,
    juz: riwaya.juz,
    lines,
    uthmani,
    simple,
    today: inTodaysSpelling({ riwaya: riwaya.id, basmala, suras, simple }, todays),
  };
}

/** How many of a reciter's timing requests to mp3quran run at once. */
const TIMING_REQUESTS = 6;

/**
 * A recitation's verse timings from mp3quran.net, each sura's timed verses exactly those of its riwaya's mushaf
 * (`quran`: a recording timed by another count is refused). mp3quran's terms: "we allow any visitor or
 * developer to copy any material or use any link" (https://www.mp3quran.net/eng/privacy, "Copyrights").
 */
export async function fetchTimings(quran: QuranData, reciter: Reciter): Promise<Timings> {
  if (quran.riwaya !== reciter.riwaya)
    throw new Error(
      `${reciter.id} reads ${reciter.riwaya}: its timings can't be checked against ${quran.riwaya}`,
    );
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
  return { id: reciter.id, riwaya: reciter.riwaya, read: reciter.read, suras };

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
 * The app's copy of the data (the desktop app's data folder: shell/electron/main.ts; the Android app's), laid
 * out as the page asks for it, served beside the built page (src/server/site.ts `more`), each riwaya's made
 * the first time it's read:
 *
 *   <folder>/kfgqpc/<package>.zip         a riwaya's package from the Complex, as fetched
 *   <folder>/web/quran/<riwaya>.json      its mushaf (buildQuran)
 *   <folder>/web/quran/<riwaya>.built     what that was built from: an older copy is built again
 *   <folder>/web/fonts/<riwaya>.ttf       its font
 *   <folder>/web/recitations/<id>.json    a reciter's timings, when the page doesn't carry them (it does)
 *
 * A page built with the mushafs in it (`bundled`, app/ui/dist: the Android app carries them, tools/build-data.ts)
 * needs none of that: its copy is the one read.
 */
export function dataFolder(folder: string, tanzil: string, bundled?: string) {
  const web = join(folder, "web");
  const inBundle = (riwaya: Riwaya) => (bundled ? join(bundled, "quran", `${riwaya.id}.json`) : null);
  const fetching = new Map<string, Promise<void>>();
  const mushaf = {
    web,
    /** The riwaya's mushaf, as the tools read it (there once it's ready). */
    quranFile(riwaya: Riwaya): string {
      const carried = inBundle(riwaya);
      return carried && existsSync(carried) ? carried : join(web, "quran", `${riwaya.id}.json`);
    },
    /** Whether the riwaya's mushaf is here, built as this version builds it (one from an earlier one: not). */
    ready(riwaya: Riwaya): boolean {
      const carried = inBundle(riwaya);
      if (carried && existsSync(carried)) return true;
      try {
        return readFileSync(join(web, "quran", `${riwaya.id}.built`), "utf8") === built(riwaya);
      } catch {
        return false;
      }
    },
    /** Fetches the riwaya's package from the Complex, checks it, and builds its mushaf from it. */
    async prepare(riwaya: Riwaya, say: (line: string) => void = () => {}) {
      const sources = join(folder, "kfgqpc");
      await fetchPackage(riwaya, sources, say);
      const zip = join(sources, packageFile(riwaya));
      const data = buildQuran(riwaya, zip, tanzil);
      mkdirSync(join(web, "quran"), { recursive: true });
      mkdirSync(join(web, "fonts"), { recursive: true });
      writeFileSync(join(web, "fonts", `${riwaya.id}.ttf`), packageFont(zip));
      writeFileSync(join(web, "quran", `${riwaya.id}.json`), JSON.stringify(data));
      // last: it says the rest is there
      writeFileSync(join(web, "quran", `${riwaya.id}.built`), built(riwaya));
      // the mushaf as Hifz kept it before it had riwayat (Qalun's), under names of its own: not read any more
      for (const old of ["quran.json", "built"]) rmSync(join(web, "quran", old), { force: true });
    },
    /** A reciter's timings (the player asks for /recitations/<id>.json): carried with the page, or fetched once;
     *  false when they can't be. */
    async timings(reciter: Reciter): Promise<boolean> {
      if (bundled && existsSync(join(bundled, "recitations", `${reciter.id}.json`))) return true;
      const file = join(web, "recitations", `${reciter.id}.json`);
      if (existsSync(file)) return true;
      const riwaya = riwayaOf(reciter.riwaya);
      if (!riwaya || !mushaf.ready(riwaya)) return false;
      let pending = fetching.get(reciter.id);
      if (!pending) {
        pending = (async () => {
          const quran = JSON.parse(readFileSync(mushaf.quranFile(riwaya), "utf8")) as QuranData;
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
  return mushaf;
}

/** A data folder (dataFolder): what the server asks of it. */
export type Mushafs = ReturnType<typeof dataFolder>;
