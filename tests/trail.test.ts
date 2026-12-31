// Where a recitation went, and the verses skipped in it (src/trail.ts).

import { expect, test } from "vite-plus/test";
import { type Heard, Trail, wordsIn } from "../src/trail.ts";
import { quran } from "./_quran.ts";

const COUNTS = [2, 3, 4, 2, 3, 4, 2, 2, 3, 3, 3, 4, 3, 5]; // the first verses of sura 78
/** A reader who takes a second for each word, told each verse's words from `from`, in runs. */
function recite(...runs: { from: number; to: number; pause?: number }[]) {
  const trail = new Trail(
    (verse) => COUNTS[verse],
    () => 78,
  );
  const skipped: number[][] = [];
  let at = 0;
  for (const { from, to, pause = 0 } of runs) {
    at += pause;
    for (let verse = from; verse <= to; verse++)
      for (let word = 1; word <= COUNTS[verse]; word++) {
        at += 1000;
        const place: Heard = { verse, word, from: { verse: from, word: 1 }, at };
        // a run is told once a few of its words are heard
        if (verse > from || word > 1 || from === runs[0].from) skipped.push(trail.came(place).skipped);
      }
  }
  return skipped.flat();
}

test("trail: going on, taking verses again and stopping a while skip nothing", () => {
  expect(recite({ from: 0, to: 13 })).toEqual([]);
  expect(recite({ from: 0, to: 6 }, { from: 3, to: 9 })).toEqual([]);
  expect(recite({ from: 0, to: 6 }, { from: 7, to: 9, pause: 20_000 })).toEqual([]);
});

test("trail: verses left out", () => {
  expect(recite({ from: 0, to: 4 }, { from: 8, to: 10 })).toEqual([5, 6, 7]);
  expect(recite({ from: 0, to: 4 }, { from: 6, to: 10 })).toEqual([5]);
});

test("trail: a verse told to its end isn't left out, however quickly the next ones come", () => {
  const trail = new Trail(
    (verse) => COUNTS[verse],
    () => 78,
  );
  let at = 0;
  for (let verse = 0; verse <= 6; verse++)
    for (let word = 1; word <= COUNTS[verse]; word++)
      trail.came({ verse, word, from: { verse: 0, word: 1 }, at: (at += 1000) });
  // the place lost for a moment, then found: three words in the time of less than two
  expect(trail.came({ verse: 8, word: 1, from: { verse: 7, word: 1 }, at: at + 1600 }).skipped).toEqual([]);
});

test("trail: verses left out after a stop, no word of them told", () => {
  const trail = new Trail(
    () => 3,
    () => 78,
  );
  let at = 0;
  for (let verse = 0; verse <= 4; verse++)
    for (let word = 1; word <= 3; word++)
      trail.came({ verse, word, from: { verse: 0, word: 1 }, at: (at += 1000) });
  // three seconds' silence; the word expected is taken as heard when the next verse but one starts
  trail.came({ verse: 5, word: 1, from: { verse: 0, word: 1 }, at: (at += 4000) });
  const next = { verse: 7, word: 1, from: { verse: 7, word: 1 }, at: at + 900 };
  expect(trail.came(next).skipped).toEqual([5, 6]);
});

test("trail: a verse said, begun again and left for the next one isn't left out", () => {
  const trail = new Trail(
    () => 6,
    () => 67,
  );
  const skipped: number[] = [];
  let at = 0;
  const say = (verse: number, words: number[], from: number) => {
    for (const word of words)
      skipped.push(...trail.came({ verse, word, from: { verse: from, word: 1 }, at: (at += 1000) }).skipped);
  };
  say(1, [1, 2, 3, 4, 5, 6], 1);
  say(2, [1, 2, 3, 4, 5], 1); // its last word said wrong: not told
  say(2, [1, 2], 2);
  say(3, [2, 3, 4, 5, 6], 3);
  expect(skipped).toEqual([]);
  // but one only begun, both times, is
  say(4, [1], 3);
  say(4, [1], 4);
  say(5, [2, 3, 4], 5);
  expect(skipped).toEqual([4]);
});

test("trail: a passage recited but not heard isn't left out", () => {
  // the words of 5, 6 and 7 take eight seconds
  expect(recite({ from: 0, to: 4 }, { from: 8, to: 10, pause: 8000 })).toEqual([]);
});

test("trail: gone back, to recite again from there", () => {
  const trail = new Trail(
    () => 4,
    () => 78,
  );
  let at = 0;
  const back = (verse: number, word: number, from: [number, number]) =>
    trail.came({ verse, word, from: { verse: from[0], word: from[1] }, at: (at += 1000) }).back;
  for (const verse of [0, 1, 2])
    for (const word of [1, 2, 3, 4]) expect(back(verse, word, [0, 1])).toBe(null);
  // the place told a word too soon
  expect(back(2, 3, [0, 1])).toBe(null);
  // in the same run, a verse taken again at once
  expect(back(2, 1, [0, 1])).toMatchObject({ verse: 2, word: 1 });
  // in another, its start told late, then right
  expect(back(1, 4, [1, 3])).toEqual({ verse: 1, word: 3 });
  expect(back(1, 4, [1, 1])).toEqual({ verse: 1, word: 1 });
  expect(back(2, 1, [1, 1])).toBe(null);
  // and ahead
  expect(back(8, 2, [8, 1])).toBe(null);
});

test("trail: too little heard to know the reader's pace, or going far ahead: nothing said", () => {
  expect(recite({ from: 0, to: 0 }, { from: 8, to: 10 })).toEqual([]);
  const far = new Trail(
    () => 3,
    () => 2,
  );
  let at = 0;
  const run = (from: number, to: number) => {
    const said: number[] = [];
    for (let verse = from; verse <= to; verse++)
      for (let word = 1; word <= 3; word++)
        said.push(...far.came({ verse, word, from: { verse: from, word: 1 }, at: (at += 1000) }).skipped);
    return said;
  };
  expect(run(0, 5)).toEqual([]);
  expect(run(40, 42)).toEqual([]);
});

test("trail: a verse's words, its signs standing alone left out", () => {
  // every verse has words, and never more than its text's pieces
  quran.data.uthmani.forEach((text) => {
    const words = wordsIn(text);
    expect(words.length).toBeGreaterThan(0);
    expect(words.length).toBeLessThanOrEqual(text.split(" ").length);
  });
  expect(quran.data.uthmani.some((text) => wordsIn(text).length < text.split(" ").length)).toBe(true);
});
