// The mistakes of a recitation, kept and taken away (src/marks.ts).

import { expect, test } from "vite-plus/test";
import { type Attempt, type Kind, Marks } from "../src/marks.ts";

const WORDS = 4;
const start = () =>
  new Marks(
    () => WORDS,
    () => 78,
  );
let clock = 0;
/** Recites whole verses in one run, a word a second. */
function recite(attempt: Attempt, from: number, to: number): void {
  for (let verse = from; verse <= to; verse++)
    for (let word = 1; word <= WORDS; word++)
      attempt.came({ verse, word, from: { verse: from, word: 1 }, at: (clock += 1000) });
}
const heard = (attempt: Attempt, id: string, verse: number, word: number, kind: Kind = "omitted_word") =>
  attempt.mistake(id, { verse, word, kind });
const told = (marks: Marks) =>
  marks.list().map(({ verse, word }) => (word ? `${verse}:${word}` : `${verse}`));

test("marks: a mistake stays until its verse is recited again", () => {
  const marks = start();
  const attempt = marks.begin(0);
  recite(attempt, 0, 3);
  heard(attempt, "a", 3, 2, "added_word");
  recite(attempt, 4, 5);
  expect(told(marks)).toEqual(["3:2"]);
  recite(attempt, 2, 2); // gone back, not there yet
  expect(told(marks)).toEqual(["3:2"]);
  recite(attempt, 2, 4);
  expect(told(marks)).toEqual([]);
});

test("marks: right this time after a pause, all are taken away; wrong again, they're told anew", () => {
  const marks = start();
  const first = marks.begin(0);
  recite(first, 0, 2);
  recite(first, 5, 6);
  heard(first, "a", 6, 2, "added_word");
  expect(told(marks)).toEqual(["3", "4", "6:2"]);
  // another recitation, whose checker numbers its own mistakes from the start again
  const second = marks.begin(2);
  recite(second, 2, 3);
  expect(told(marks)).toEqual(["4", "6:2"]);
  recite(second, 2, 6);
  expect(told(marks)).toEqual([]);
  heard(second, "a", 6, 2, "added_word");
  expect(told(marks)).toEqual(["6:2"]);
  recite(second, 2, 6);
  second.came({ verse: 7, word: 1, from: { verse: 2, word: 1 }, at: (clock += 1000) });
  expect(told(marks)).toEqual([]);
});

test("marks: after a pause, only what is recited again loses its marks", () => {
  const marks = start();
  const first = marks.begin(0);
  recite(first, 0, 6);
  heard(first, "a", 1, 2);
  heard(first, "b", 6, 2);
  recite(marks.begin(3), 3, 5);
  expect(told(marks)).toEqual(["1:2", "6:2"]);
});

test("marks: a word to check is told as such, until it's known to be wrong or said right", () => {
  const marks = start();
  const attempt = marks.begin(0);
  const unsure = () => marks.list().map((m) => [m.verse, m.word, m.unsure]);
  recite(attempt, 0, 3);
  attempt.mistake("a", { verse: 3, word: 2, kind: "wrong_word", unsure: true });
  attempt.mistake("b", { verse: 2, word: 2, kind: "wrong_word", unsure: true });
  expect(unsure()).toEqual([
    [2, 2, true],
    [3, 2, true],
  ]);
  // another mistake at the same word, sure: one mark, not two
  heard(attempt, "c", 3, 2, "wrong_word");
  expect(unsure()).toEqual([
    [2, 2, true],
    [3, 2, false],
  ]);
  // and told twice, it's one to check
  attempt.mistake("d", { verse: 2, word: 2, kind: "added_word", unsure: true });
  expect(unsure()).toHaveLength(2);
  recite(attempt, 2, 4);
  expect(unsure()).toEqual([]);
});

test("marks: no word to check before the first one heard, nor where no place was", () => {
  const marks = start();
  const lost = marks.begin(1);
  lost.mistake("a", { verse: 1, word: 2, kind: "added_word", unsure: true });
  expect(told(marks)).toEqual([]);
  // they began in the middle of the verse
  lost.came({ verse: 1, word: 4, from: { verse: 1, word: 3 }, at: (clock += 1000) });
  lost.mistake("b", { verse: 1, word: 1, kind: "skipped_passage", unsure: true });
  expect(told(marks)).toEqual([]);
  lost.mistake("c", { verse: 1, word: 3, kind: "wrong_word", unsure: true });
  expect(told(marks)).toEqual(["1:3"]);
  // waiting for the place, and there
  const next = marks.begin(5);
  next.mistake("a", { verse: 5, word: 2, kind: "wrong_word", unsure: true });
  next.came({ verse: 5, word: 3, from: { verse: 5, word: 1 }, at: (clock += 1000) });
  expect(told(marks)).toEqual(["1:3", "5:2"]);
});

test("marks: nothing comes once they're cleared, however late it's told", () => {
  const marks = start();
  const attempt = marks.begin(0);
  recite(attempt, 0, 3);
  marks.clear();
  heard(attempt, "a", 3, 2);
  recite(attempt, 6, 7);
  expect(told(marks)).toEqual([]);
  // only stopped, what's told a little after counts
  const next = marks.begin(0);
  recite(next, 0, 3);
  heard(next, "a", 3, 2);
  expect(told(marks)).toEqual(["3:2"]);
  next.withdrawn("a");
  expect(told(marks)).toEqual([]);
});

test("marks: a mistake heard where the reader never was is never told", () => {
  const marks = start();
  const attempt = marks.begin(0);
  recite(attempt, 0, 1);
  // taken for a passage far ahead, for a word
  attempt.came({ verse: 22, word: 1, from: { verse: 22, word: 1 }, at: (clock += 1000) });
  heard(attempt, "a", 22, 1, "wrong_word");
  recite(attempt, 2, 15);
  expect(told(marks)).toEqual([]);
});

test("marks: a mistake made elsewhere is told once the reader is known to be there", () => {
  const marks = start();
  const attempt = marks.begin(0);
  recite(attempt, 0, 1);
  attempt.came({ verse: 50, word: 3, from: { verse: 50, word: 1 }, at: (clock += 1000) });
  heard(attempt, "a", 50, 2);
  expect(told(marks)).toEqual([]);
  recite(attempt, 50, 53);
  expect(told(marks)).toEqual(["50:2"]);
});
