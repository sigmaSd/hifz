import { expect, test } from "vite-plus/test";
import { normalizeArabic, parseRef } from "../src/quran.ts";
import { quran } from "./_quran.ts";

test("text: every verse of the Qalun text (the Madinan count), 604 pages covering all of them", () => {
  expect(quran.data.riwaya).toBe("Qalun 'an Nafi'");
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

test("text: the basmala goes above every sura but At-Tawba, and isn't part of any first verse", () => {
  for (let s = 1; s <= 114; s++) expect(quran.display(quran.verse(quran.index(s, 1))).basmala).toBe(s !== 9);
  expect(quran.data.basmala.split(" ")).toHaveLength(4);
  // taken from 27:30, where it's part of the verse
  expect(quran.data.uthmani[quran.index(27, 30)].endsWith(quran.data.basmala)).toBe(true);
  expect(normalizeArabic(quran.data.uthmani[0]).startsWith(normalizeArabic(quran.data.basmala))).toBe(false);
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
