// Turns the mushaf's verified text into the one JSON file the page loads (app/ui/public/quran/quran.json,
// generated, not committed), and puts its font beside it (app/ui/public/fonts/).
//
// The mushaf is the riwaya of Qalun 'an Nafi' (the reading of Tunisia, Libya and parts of Mauritania), from
// the King Fahd Glorious Quran Printing Complex: its Qalun Uthmanic data, version 10 (data/kfgqpc/, fetched
// by tools/fetch-qalun.ts and checked against pinned checksums). Its verse numbers are the Madinan count
// (6,214 verses: Al-Fatiha's basmala isn't a verse, Al-Baqara has 285), and its pages are those of the
// Complex's Qalun mushaf (604).
//
// The verses' letters and marks are copied as they are; only the spaces change: the number at the end of
// each verse is taken off (the reader draws its own), and the non-breaking space after a ۞ becomes a space.
// The sura names (English and transliterated) and Meccan/Medinan come from Tanzil's metadata (data/tanzil).
// Run by `pnpm start` / `pnpm ui`; on its own: `node tools/build-data.ts`.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { normalizeArabic, type QuranData } from "../src/quran.ts";

const root = new URL("../", import.meta.url).pathname;
const source = `${root}data/kfgqpc/QaloonData_v10.json`;
const font = `${root}data/kfgqpc/qaloon.10.woff2`;
if (!existsSync(source) || !existsSync(font)) {
  console.error("The Qalun text isn't here yet: run `node tools/fetch-qalun.ts` first.");
  process.exit(1);
}

type Row = { jozz: number; page: string; sura_no: number; aya_no: number; aya_text: string };
const rows = JSON.parse(readFileSync(source, "utf8").replace(/^\uFEFF/, "")) as Row[];
const fail = (message: string) => {
  throw new Error(`${source}: ${message}`);
};
if (rows.length !== 6214) fail(`${rows.length} verses, expected 6214`);

/** The verse without its number; the space after a ۞ an ordinary one. */
function text(row: Row): string {
  const m = /^([\s\S]*)\u00A0[\u0660-\u0669]+$/.exec(row.aya_text);
  if (!m) fail(`${row.sura_no}:${row.aya_no} doesn't end with its number`);
  return m![1].replace(/\u00A0/g, " ");
}

/** A `QuranData.<name> = [ \u2026 ];` array from Tanzil's quran-data.js, read as JSON. */
function metaArray(name: string): unknown[] {
  const js = readFileSync(`${root}data/tanzil/quran-data.js`, "utf8");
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
}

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
const suras = (metaArray("Sura") as SuraRow[]).slice(0, 114).map(([, , , , name, tname, ename, type], k) => {
  const sura = { start, ayas: counts[k], name, tname, ename, type };
  start += counts[k];
  return sura;
});

/** The first verse starting on each page, and of each juz' ("85-86": a verse running over two pages). */
const firsts = (key: (row: Row) => number, total: number, what: string) =>
  Array.from({ length: total }, (_, k) => {
    const row = rows.find((r) => key(r) === k + 1);
    if (!row) fail(`no verse starts ${what} ${k + 1}`);
    return [row!.sura_no, row!.aya_no] as [number, number];
  });
const pages = firsts((r) => Number(String(r.page).split(/[–-]/)[0]), 604, "page");
const juz = firsts((r) => r.jozz, 30, "juz'");

// The basmala, shown above every sura but At-Tawba (it isn't a verse in this count): its words as this mushaf
// writes them, from 27:30, where they are part of a verse. Found by their letters, not typed.
const basmalaLetters = normalizeArabic(
  readFileSync(`${root}data/tanzil/quran-simple-clean.txt`, "utf8")
    .split("\n")
    .find((l) => l.startsWith("1|1|"))!
    .slice(4),
);
const inNaml = uthmani[suras[26].start + 29].split(" ");
const basmala = inNaml.slice(-4).join(" ");
if (normalizeArabic(basmala) !== basmalaLetters) fail("27:30 doesn't end with the basmala");

const data: QuranData = {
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

mkdirSync(`${root}app/ui/public/quran`, { recursive: true });
writeFileSync(`${root}app/ui/public/quran/quran.json`, JSON.stringify(data));
mkdirSync(`${root}app/ui/public/fonts`, { recursive: true });
copyFileSync(font, `${root}app/ui/public/fonts/qaloon.woff2`);
console.log(
  `quran.json: ${data.riwaya}, ${data.suras.length} suras, ${data.pages.length} pages, ${data.uthmani.length} verses`,
);
