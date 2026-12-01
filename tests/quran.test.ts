import { expect, test } from "vite-plus/test";
import { normalizeArabic, parseRef } from "../src/quran.ts";
import { quran } from "./_quran.ts";

test("text: every verse of the Tanzil text, 604 pages covering all of them", () => {
  expect(quran.verseCount).toBe(6236);
  let total = 0;
  for (let p = 1; p <= 604; p++) total += quran.page(p).length;
  expect(total).toBe(6236);
  expect(quran.pageOf(2, 255)).toBe(42);
  expect(quran.page(604).at(-1)).toMatchObject({ sura: 114, aya: 6 });
});

test("text: the basmala is shown apart for every sura but 1 and 9, and the verse keeps the rest", () => {
  for (let s = 2; s <= 114; s++) expect(quran.display(quran.verse(quran.index(s, 1))).basmala).toBe(s !== 9);
  expect(quran.display(quran.verse(quran.index(1, 1))).basmala).toBe(false);
  const v = quran.verse(quran.index(2, 1));
  expect(v.text.endsWith(quran.display(v).text)).toBe(true);
});

test("refs: index and ref are inverse, invalid verses are refused", () => {
  for (const i of [0, 7, 6235, 3000]) expect(quran.index(quran.ref(i).sura, quran.ref(i).aya)).toBe(i);
  expect(quran.valid(1, 8)).toBe(false);
  expect(() => quran.index(115, 1)).toThrow(RangeError);
  expect(parseRef("2:255-257")).toEqual({ sura: 2, from: 255, to: 257 });
  expect(parseRef("٢:٢٥٥")).toEqual({ sura: 2, from: 255, to: 255 });
  expect(parseRef("page 2")).toBeNull();
});

test("search: ignores diacritics and hamza shapes", () => {
  // every alef with a hamza or a wasla is a plain alef; marks go
  expect(normalizeArabic("\u0623\u0625\u0622\u0671 \u0628\u064E\u0651")).toBe(
    "\u0627\u0627\u0627\u0627 \u0628",
  );
  // the opening of 2:255, taken from the Uthmani text with its marks, finds it and its twin 3:2
  const at = quran.index(2, 255);
  const opening = (text: string) => text.split(" ").slice(0, 7).join(" ");
  expect(normalizeArabic(opening(quran.data.uthmani[at]))).toBe(
    normalizeArabic(opening(quran.data.simple[at])),
  );
  const r = quran.search(opening(quran.data.uthmani[at]));
  expect(r.verses.map((v) => `${v.sura}:${v.aya}`)).toEqual(["2:255", "3:2"]);
});

test("similar: finds the known twin of 2:5 and of 2:35, not the neighbours", () => {
  expect(quran.similar(2, 5)[0].verse).toMatchObject({ sura: 31, aya: 5 });
  const s = quran.similar(2, 35);
  expect(s[0].verse).toMatchObject({ sura: 7, aya: 19 });
  expect(s[0].shared.split(" ").length).toBeGreaterThan(5);
  // the shared words as the mushaf writes them: a run of the other verse's Uthmani text
  expect(` ${quran.data.uthmani[quran.index(7, 19)]} `).toContain(` ${s[0].shared} `);
});
