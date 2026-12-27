// The verses that fit what's heard before it's sure (src/fitting.ts), with the mushaf of Hafs.

import { expect, test } from "vite-plus/test";
import { fitting, type Span } from "../src/fitting.ts";
import { hafs } from "./_quran.ts";

const span = (surah: number, ayah: number, from: number, to: number): Span => ({
  from: { surah, ayah, word: from },
  to: { surah, ayah, word: to },
});

test("fitting: a refrain is every verse that has it, not only those named", () => {
  const { verses, total } = fitting(hafs, [span(55, 16, 1, 4), span(55, 18, 1, 4)], 40);
  expect(total).toBe(31);
  expect(verses.length).toBe(31);
  expect(verses.every((v) => v.sura === 55)).toBe(true);
  // best first, counted past the limit
  expect(verses.slice(0, 2).map((v) => v.aya)).toEqual([16, 18]);
  expect(fitting(hafs, [span(55, 16, 1, 4)], 5)).toMatchObject({ total: 31, verses: { length: 5 } });
});

test("fitting: a word alone says nothing yet", () => {
  expect(fitting(hafs, [span(78, 4, 1, 1), span(2, 3, 1, 1)], 30)).toEqual({ verses: [], total: 0 });
  expect(fitting(hafs, [], 30).total).toBe(0);
});

test("fitting: from a verse into the next, only the places named", () => {
  const over = { from: { surah: 78, ayah: 4, word: 2 }, to: { surah: 78, ayah: 5, word: 1 } };
  expect(fitting(hafs, [over], 30).verses.map((v) => [v.sura, v.aya])).toEqual([[78, 4]]);
});
