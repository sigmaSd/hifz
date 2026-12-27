import { expect, test } from "vite-plus/test";
import { normalizeArabic, parseRef } from "../src/quran.ts";
import { hafs, quran } from "./_quran.ts";

test("text: every verse of the Qalun text (the Madinan count), 604 pages covering all of them", () => {
  expect(quran.data.riwaya).toBe("qalun");
  expect(quran.verseCount).toBe(6214);
  expect(quran.data.suras[0].ayas).toBe(7);
  expect(quran.data.suras[1].ayas).toBe(285);
  let total = 0;
  for (let p = 1; p <= 604; p++) total += quran.page(p).length;
  expect(total).toBe(6214);
  // the first sentence of Ayat al-Kursi is a verse of its own in this count: 2:253, on page 42
  expect(quran.data.simple[quran.index(2, 253)].split(" ")).toHaveLength(7);
  expect(quran.pageOf(2, 253)).toBe(42);
  expect(quran.page(604).at(-1)).toMatchObject({ sura: 114, aya: 6 });
});

test("text: every verse of the Hafs text (the Kufan count), 604 pages covering all of them", () => {
  expect(hafs.data.riwaya).toBe("hafs");
  expect(hafs.verseCount).toBe(6236);
  expect(hafs.data.suras[0].ayas).toBe(7);
  expect(hafs.data.suras[1].ayas).toBe(286);
  let total = 0;
  for (let p = 1; p <= 604; p++) total += hafs.page(p).length;
  expect(total).toBe(6236);
  expect(hafs.page(604).at(-1)).toMatchObject({ sura: 114, aya: 6 });
  // Al-Fatiha's basmala is its first verse: its heading, then that verse; no basmala drawn above it
  expect(hafs.lines(1)[0]).toEqual({ sura: 1 });
  expect(hafs.lines(1)[1]).toEqual({ verses: [{ index: 0, from: 0, to: 4, last: true }] });
  expect(normalizeArabic(hafs.data.uthmani[0])).toBe(normalizeArabic(hafs.data.basmala));
  expect(hafs.display(hafs.verse(0)).basmala).toBe(false);
  for (let s = 2; s <= 114; s++) expect(hafs.display(hafs.verse(hafs.index(s, 1))).basmala).toBe(s !== 9);
  expect(hafs.lines(2)[1]).toEqual({ basmala: true });
});

test("text: the basmala goes above every sura but At-Tawba, and isn't part of any first verse", () => {
  for (let s = 1; s <= 114; s++) expect(quran.display(quran.verse(quran.index(s, 1))).basmala).toBe(s !== 9);
  expect(quran.data.basmala.split(" ")).toHaveLength(4);
  // taken from 27:30, where it's part of the verse
  expect(quran.data.uthmani[quran.index(27, 30)].endsWith(quran.data.basmala)).toBe(true);
  expect(normalizeArabic(quran.data.uthmani[0]).startsWith(normalizeArabic(quran.data.basmala))).toBe(false);
});

for (const [name, q] of [
  ["Qalun", quran],
  ["Hafs", hafs],
] as const)
  test(`lines (${name}): each page as printed, 15 lines (8 on the first two), every word of every verse on one line, in order`, () => {
    const next = [0, 0];
    let runOver = 0;
    for (let p = 1; p <= 604; p++) {
      const lines = q.lines(p);
      expect(lines).toHaveLength(p <= 2 ? 8 : 15);
      for (const line of lines) {
        if (!("verses" in line)) continue;
        for (const v of line.verses) {
          expect([v.index, v.from]).toEqual(next);
          const words = q.data.uthmani[v.index].split(" ").length;
          expect(v.to <= words && v.last === (v.to === words)).toBe(true);
          next.splice(0, 2, ...(v.last ? [v.index + 1, 0] : [v.index, v.to]));
        }
      }
      const first = q.shownOn(p)[0];
      if (first !== q.page(p)[0].index) runOver++;
    }
    expect(next).toEqual([q.verseCount, 0]);
    // Qalun's print has verses that run over a page's end (their end shown on the next page, before the page's
    // first verse); Hafs's ends every page with a verse
    expect(runOver > 0).toBe(q === quran);
    // At-Tawba's heading is followed by its first verse, no basmala
    const tawba = q.lines(q.pageOf(9, 1));
    const k = tawba.findIndex((l) => "sura" in l && l.sura === 9);
    expect("verses" in tawba[k + 1]).toBe(true);
  });

test("lines: Qalun's Al-Fatiha has a heading, then its basmala, not a verse", () => {
  expect(quran.lines(1).slice(0, 2)).toEqual([{ sura: 1 }, { basmala: true }]);
});

test("search: the letters with a vowel attached are their letter (the Complex's Qalun text since 3.0)", () => {
  // alef with an attached fatha, kasra; open fathatan; the ya with three dots below
  expect(
    normalizeArabic(
      "\u0870\u0644\u0644\u0647 \u0647\u062F\u0649\u08F0 \u0627\u0644\u0646\u0628\u064A\u06D1\u0646",
    ),
  ).toBe("\u0627\u0644\u0644\u0647 \u0647\u062F\u064A \u0627\u0644\u0646\u0628\u064A\u064A\u0646");
  // "الحمد لله رب" finds Al-Fatiha's first verse (its alefs written with a vowel attached: ࡴ۬لْحَمْدُ)
  expect(quran.search("الحمد لله رب").verses[0]).toMatchObject({ sura: 1, aya: 1 });
});

test("juz: each page's juz', the 30 in order, each starting on its own page", () => {
  expect(quran.juzOf(1)).toBe(1);
  expect(quran.juzOf(21)).toBe(1);
  expect(quran.juzOf(22)).toBe(2);
  expect(quran.juzOf(604)).toBe(30);
  const seen = Array.from({ length: 604 }, (_, k) => quran.juzOf(k + 1));
  expect(new Set(seen).size).toBe(30);
  expect(seen.every((juz, k) => k === 0 || juz === seen[k - 1] || juz === seen[k - 1] + 1)).toBe(true);
});

test("refs: index and ref are inverse, invalid verses are refused", () => {
  for (const i of [0, 7, 6213, 3000]) expect(quran.index(quran.ref(i).sura, quran.ref(i).aya)).toBe(i);
  expect(quran.valid(1, 8)).toBe(false);
  expect(quran.valid(2, 286)).toBe(false);
  expect(() => quran.index(115, 1)).toThrow(RangeError);
  expect(parseRef("2:255-257")).toEqual({ sura: 2, from: 255, to: 257 });
  expect(parseRef("\u0662:\u0662\u0665\u0665")).toEqual({ sura: 2, from: 255, to: 255 });
  expect(parseRef("page 2")).toBeNull();
});

test("search: ignores diacritics, hamza shapes and the dotless final ya", () => {
  // every alef with a hamza or a wasla is a plain alef; marks go; the Maghribi final ya (\u06D2) is a ya
  expect(normalizeArabic("\u0623\u0625\u0622\u0671 \u0628\u064E\u0651 \u0641\u06D2")).toBe(
    "\u0627\u0627\u0627\u0627 \u0628 \u0641\u064A",
  );
  // the first sentence of Ayat al-Kursi, with its marks, finds 2:253 and 3:1, which opens with it
  const r = quran.search(quran.data.uthmani[quran.index(2, 253)]);
  expect(r.verses.map((v) => `${v.sura}:${v.aya}`)).toEqual(["2:253", "3:1"]);
});

test("similar: finds the known twin of 2:4 and of 2:34 (Qalun's numbers), not the neighbours", () => {
  expect(quran.similar(2, 4)[0].verse).toMatchObject({ sura: 31, aya: 4 });
  const s = quran.similar(2, 34);
  expect(s[0].verse).toMatchObject({ sura: 7, aya: 18 });
  expect(s[0].shared.split(" ").length).toBeGreaterThan(5);
  // the shared words as the mushaf writes them: a run of the other verse's Uthmani text
  expect(` ${quran.data.uthmani[quran.index(7, 18)]} `).toContain(` ${s[0].shared} `);
});

for (const [name, q] of [
  ["Qalun", quran],
  ["Hafs", hafs],
] as const)
  test(`pages: each piece of a verse is on the page it's printed on, in ${name}`, () => {
    for (let p = 1; p <= 604; p++)
      for (const line of q.lines(p)) {
        if (!("verses" in line)) continue;
        for (const { index, from, to } of line.verses) {
          expect([q.pageAt(index, from), q.pageAt(index, to - 1)]).toEqual([p, p]);
          const part = q.partOn(p, index);
          expect(part.from <= from && to <= part.to && part.to <= part.of).toBe(true);
        }
      }
  });
