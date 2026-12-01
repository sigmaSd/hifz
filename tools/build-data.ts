// Turns the verbatim Tanzil files in data/tanzil/ into one JSON file the page loads
// (app/ui/public/quran/quran.json, generated, not committed). The verses' text is copied character for
// character: the Tanzil license forbids changing it, and a memorizer must never see an altered verse.
// Run by `npm run dev` / `ui` / `deploy`; on its own: `node tools/build-data.ts`.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { QuranData } from "../src/quran.ts";

const root = new URL("../", import.meta.url).pathname;
const read = (f: string) => readFileSync(`${root}data/tanzil/${f}`, "utf8");

/** "sura|aya|text" lines, in order; the license block (lines starting with #) is skipped. */
function verses(file: string): string[] {
  const out: string[] = [];
  for (const line of read(file).split("\n")) {
    const m = line.match(/^(\d+)\|(\d+)\|(.*)$/);
    if (m) out.push(m[3].replace(/\r$/, ""));
  }
  if (out.length !== 6236) throw new Error(`${file}: ${out.length} verses, expected 6236`);
  return out;
}

/** A `QuranData.<name> = [ … ];` array from Tanzil's quran-data.js, read as JSON. */
function metaArray(name: string): unknown[] {
  const js = read("quran-data.js");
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

type SuraRow = [number, number, number, number, string, string, string, string];
const suras = (metaArray("Sura") as SuraRow[])
  .slice(0, 114)
  .map(([start, ayas, , , name, tname, ename, type]) => ({
    start,
    ayas,
    name,
    tname,
    ename,
    type,
  }));
const pages = (metaArray("Page") as [number, number][]).slice(0, 604);
const juz = (metaArray("Juz") as [number, number][]).slice(0, 30);

const data: QuranData = {
  source:
    "Tanzil Quran Text (Uthmani and Simple Clean), Copyright (C) 2007-2025 Tanzil Project, CC BY 3.0, https://tanzil.net",
  suras,
  pages,
  juz,
  uthmani: verses("quran-uthmani.txt"),
  simple: verses("quran-simple-clean.txt"),
};

mkdirSync(`${root}app/ui/public/quran`, { recursive: true });
writeFileSync(`${root}app/ui/public/quran/quran.json`, JSON.stringify(data));
console.log(
  `quran.json: ${data.suras.length} suras, ${data.pages.length} pages, ${data.uthmani.length} verses`,
);
