// Whether the reader is really where Tilawa hears them (src/steady.ts).

import { expect, test } from "vite-plus/test";
import { Steady } from "../src/steady.ts";
import { wordsIn } from "../src/trail.ts";
import { hafs as quran } from "./_quran.ts";

const steady = (verse: number) => new Steady((v) => wordsIn(quran.data.uthmani[v]).length, verse);
/** Heard word by word from a verse's word: whether each place was followed. */
function heard(reader: Steady, sura: number, aya: number, word: number, count: number): boolean[] {
  const from = { verse: quran.index(sura, aya), word };
  const at = { ...from };
  return Array.from({ length: count }, () => {
    const followed = reader.came({ ...at, from });
    if (at.word < wordsIn(quran.data.uthmani[at.verse]).length) at.word++;
    else Object.assign(at, { verse: at.verse + 1, word: 1 });
    return followed;
  });
}

test("steady: a sura's letters or basmala taken for another's don't send the reader there", () => {
  const reader = steady(quran.index(2, 1));
  expect(heard(reader, 3, 1, 1, 5)).toEqual(Array(5).fill(false));
  expect(heard(reader, 27, 30, 5, 8)).toEqual(Array(8).fill(false));
  expect(heard(reader, 2, 1, 1, 4)).toEqual(Array(4).fill(true));
});

test("steady: near, back or on, is followed at once; far, once it goes on", () => {
  const reader = steady(quran.index(78, 9));
  expect(heard(reader, 78, 12, 1, 1)).toEqual([true]);
  expect(heard(reader, 78, 3, 1, 1)).toEqual([true]);
  expect(heard(reader, 2, 2, 1, 14)).toEqual([...Array(11).fill(false), true, true, true]);
  expect(heard(reader, 2, 5, 1, 1)).toEqual([true]);
});

test("steady: another sura on the page before the reader is followed at once, however short", () => {
  const page = quran.pageOf(108, 1);
  const seen = (v: number) => quran.pageOf(quran.ref(v).sura, quran.ref(v).aya) === page;
  const reader = new Steady((v) => wordsIn(quran.data.uthmani[v]).length, quran.page(page)[0].index, seen);
  expect(heard(reader, 108, 1, 1, 3)).toEqual([true, true, true]);
  expect(heard(reader, 27, 30, 5, 4)).toEqual(Array(4).fill(false));
});
