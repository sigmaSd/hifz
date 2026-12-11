import { expect, test } from "vite-plus/test";
import { joins, share } from "../app/ui/kashida.ts";
import { quran } from "./_quran.ts";

test("joins: between letters that join, after a letter's marks, the word's last first", () => {
  // كتب: after the kaf, after the ta
  expect(joins("كتب")).toEqual([[2, 1]]);
  // with vowels: the stroke comes after them, not between a letter and its vowel
  expect(joins("كَتَبَ")).toEqual([[4, 2]]);
  // two words: offsets into the whole piece
  expect(joins("كتب كتب")).toEqual([
    [2, 1],
    [6, 5],
  ]);
});

test("joins: none after a letter that doesn't join the next, none inside lam-alef", () => {
  // دار: dal and alef don't join what follows
  expect(joins("دار")).toEqual([]);
  // سلام: after the sin; lam-alef stays one shape
  expect(joins("سلام")).toEqual([[1]]);
  // an alef with a vowel attached (the Complex's Qalun text) makes lam-alef too
  expect(joins("سلࡰم")).toEqual([[1]]);
});

test("joins: the name of Allah is left as written", () => {
  const basmala = quran.data.basmala;
  const words = basmala.split(" ");
  const places = joins(basmala);
  expect(places).toHaveLength(words.length - 1);
  const allah = basmala.indexOf(words[1]);
  for (const at of places.flat()) expect(at <= allah || at > allah + words[1].length).toBe(true);
});

test("share: one stroke to each word in turn, at most `most` at one place", () => {
  const out = share([["a", "b"], ["c"]], 5, 2);
  expect(Object.fromEntries(out)).toEqual({ a: 2, b: 1, c: 2 });
  // no more room: fewer than asked
  expect(Object.fromEntries(share([["a"]], 10, 3))).toEqual({ a: 3 });
  expect(share([], 4).size).toBe(0);
});
