// Following a recitation (src/follow.ts). What's heard is taken from the mushaf's own words, a few seconds' worth
// at a time; how it does with a real voice and a real speech model is tools/eval-follow.ts's to measure.

import { expect, test } from "vite-plus/test";
import { Follower } from "../src/follow.ts";
import { normalizeArabic } from "../src/quran.ts";
import { quran } from "./_quran.ts";

const follower = new Follower(quran);
const words = (sura: number, aya: number) =>
  normalizeArabic(quran.data.simple[quran.index(sura, aya)]).split(" ").filter(Boolean);
/** Heard: the last `n` words of what was recited. */
const last = (n: number, ...recited: string[][]) => recited.flat().slice(-n).join(" ");
const at = (sura: number, aya: number) => quran.index(sura, aya);

test("follow: verse after verse, and how much of each is left", () => {
  follower.start(at(67, 1));
  const first = words(67, 1);
  expect(follower.heard(first.slice(0, 4).join(" "))).toEqual({
    verse: at(67, 1),
    left: first.length - 4,
    words: first.length,
    sure: true,
  });
  expect(follower.heard(first.join(" "))).toMatchObject({ verse: at(67, 1), left: 0 });
  const next = words(67, 2).slice(0, 5);
  expect(follower.heard(last(9, first, next))).toMatchObject({ verse: at(67, 2), sure: true });
});

test("follow: a verse taken again, and one from a little before", () => {
  follower.start(at(78, 8));
  follower.heard(last(9, words(78, 8), words(78, 9)));
  // 78:10 begins as 78:9 does: the last words tell which it is
  expect(follower.heard(last(9, words(78, 9), words(78, 9)))).toMatchObject({ verse: at(78, 9), left: 0 });
  follower.heard(last(9, words(78, 10), words(78, 11)));
  expect(follower.heard(last(9, words(78, 8), words(78, 9))).verse).toBe(at(78, 9));
});

test("follow: words that fit nowhere leave the place as it is", () => {
  follower.start(at(36, 13));
  const { verse } = follower.heard(words(36, 13).join(" "));
  for (const text of ["", "hello there", "one two three four five six"])
    expect(follower.heard(text)).toMatchObject({ verse, sure: false });
});

test("follow: started or gone on elsewhere, found once it's clear; at once on the page shown", () => {
  const there = last(9, words(18, 9), words(18, 10));
  follower.start(at(36, 1));
  follower.heard(words(36, 2).concat(words(36, 3)).join(" "));
  expect(follower.heard(there).sure).toBe(false);
  expect(follower.heard(there).sure).toBe(false);
  expect(follower.heard(there)).toMatchObject({ verse: at(18, 10), sure: true });
  follower.start(at(36, 1));
  follower.heard(words(36, 2).concat(words(36, 3)).join(" "));
  const page = quran.page(quran.pageOf(18, 10));
  expect(follower.heard(there, [page[0].index, page.at(-1)!.index]).verse).toBe(at(18, 10));
});

test("follow: into the next sura, through its basmala", () => {
  follower.start(at(112, 4));
  follower.heard(words(112, 4).join(" "));
  const basmala = normalizeArabic(quran.data.basmala).split(" ");
  const place = follower.heard(last(8, words(112, 4), basmala));
  expect(place.verse).toBe(at(113, 1));
  expect(place.left).toBe(words(113, 1).length);
});

test("follow: the mushaf's last verse is an end too", () => {
  follower.start(at(114, 5));
  expect(follower.heard(last(9, words(114, 5), words(114, 6)))).toMatchObject({ verse: at(114, 6), left: 0 });
});
