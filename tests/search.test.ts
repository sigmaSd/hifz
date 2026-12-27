// Searching by today's spelling, in mushafs written in their own. What's typed is looked for in each verse as the
// mushaf writes it (typedPattern) and as it's spelled today (QuranData.today, from Tanzil's text: src/today.ts).

import { expect, test } from "vite-plus/test";
import { nameMatches, normalizeArabic, Quran, typedPattern } from "../src/quran.ts";
import { similarity } from "../src/likeness.ts";
import { hafs, quran } from "./_quran.ts";

const BOTH = [quran, hafs];
/** A verse in today's spelling, as words. */
const today = (q: Quran, i: number) => q.data.today[i].split(" ");
const indexes = (q: Quran, typed: string) => q.search(typed, Infinity).verses.map((v) => v.index);
/** A word without the letters the two spellings differ by most. */
const bare = (word: string) => normalizeArabic(word).replace(/[اء]/g, "");

test("today's spelling: each verse's words are its own, in both counts", () => {
  for (const q of BOTH) {
    expect(q.data.today.length).toBe(q.verseCount);
    const doubtful: number[] = [];
    for (let i = 0; i < q.verseCount; i++) {
      const theirs = today(q, i).map(bare);
      const ours = q.data.simple[i].split(" ").filter(Boolean).map(bare);
      // the same first and last word (one may be written as two), and about the same letters between
      const starts = [theirs[0], theirs[0] + (theirs[1] ?? "")].map((word) => similarity(word, ours[0]));
      const ends = [theirs.at(-1)!, (theirs.at(-2) ?? "") + theirs.at(-1)!].map((word) =>
        similarity(word, ours.at(-1)!),
      );
      if (
        Math.max(...starts) < 0.5 ||
        Math.max(...ends) < 0.5 ||
        similarity(theirs.join(""), ours.join("")) < 0.75
      )
        doubtful.push(i);
    }
    expect(doubtful).toEqual([]);
  }
  // every word of Tanzil's kept, in order: Qalun's count leaves out Al-Fatiha's basmala, which isn't a verse there
  const all = (q: Quran) => q.data.today.join(" ").split(" ");
  expect(all(quran)).toEqual(all(hafs).slice(4));
});

test("search: every word and phrase in today's spelling finds its verse", () => {
  for (const q of BOTH)
    for (let k = 0; k < 900; k++) {
      const i = (k * 6997) % q.verseCount;
      const words = today(q, i);
      const at = (k * 31) % words.length;
      const typed = words.slice(at, at + 1 + (k % 6)).join(" ");
      const found = q.search(typed, Infinity);
      expect([typed, found.close, found.verses.some((v) => v.index === i)]).toEqual([typed, false, true]);
    }
}, 60_000); // a slow macOS runner took over 5 s

test("search: the rules for the mushaf's spelling find a word's verses, and few others", () => {
  // the rules alone, for the words a riwaya reads otherwise than Hafs
  const verses = new Map<string, Set<number>>();
  for (let i = 0; i < hafs.verseCount; i++)
    for (const word of today(hafs, i)) {
      if (!verses.has(word)) verses.set(word, new Set());
      verses.get(word)!.add(i);
    }
  let [hits, wrong] = [0, 0];
  for (const [word] of [...verses].filter(([w], k) => k % 20 === 0 && w.length >= 4)) {
    expect(typedPattern(word)).not.toBeNull();
    const got = indexes(hafs, word);
    hits += got.length;
    wrong += got.filter((i) => !normalizeArabic(hafs.data.today[i]).includes(normalizeArabic(word))).length;
  }
  expect(wrong / hits).toBeLessThan(0.12);
});

test("search: what follows no rule, its place in the verse shown", () => {
  for (const typed of ["بأيد", "يا ابن أم", "سأريكم", "لأذبحنه", "وجيء"])
    for (const q of BOTH) {
      const { close, verses } = q.search(typed);
      expect([typed, close, verses.length > 0]).toEqual([typed, false, true]);
      const word = bare(typed.split(" ").at(-1)!);
      const shown = verses.some(
        (v) =>
          normalizeArabic(v.text) !== "" &&
          q
            .excerpt(v.index, typed)
            .split(" ")
            .some((w) => similarity(bare(w), word) >= 0.5 || bare(w).includes(word)),
      );
      expect([typed, shown]).toEqual([typed, true]);
    }
});

test("search: a word mistyped, or a space missing, finds the closest verses, and says so", () => {
  for (const q of BOTH) {
    const right = indexes(q, "الشيطان");
    for (const typed of ["الشيتان", "الشيطاان", "الشطيان"]) {
      const found = q.search(typed, Infinity);
      expect([typed, found.close]).toEqual([typed, true]);
      expect(right).toEqual(expect.arrayContaining(found.verses.slice(0, 5).map((v) => v.index)));
    }
    expect(q.search("الحمدلله رب العالمين").verses.length).toBeGreaterThan(0);
  }
  // not a word of the Quran, nor near one: nothing
  expect(hafs.search("تلفزيون")).toEqual({ total: 0, close: false, verses: [] });
  expect(hafs.search("baqara").total).toBe(0);
  expect(hafs.search(" ").total).toBe(0);
});

test("search: words the mushafs write with a small alef, a waw, a ya or a hamza of their own", () => {
  for (const q of [quran, hafs])
    for (const word of ["الرحمان", "الكتاب", "الصلاة", "السماوات", "إبراهيم", "القرآن", "يسألونك", "الليل"]) {
      const { total, verses } = q.search(word);
      expect([word, total > 5]).toEqual([word, true]);
      // its words around the match, cut from the verse as the mushaf writes it
      const excerpt = q.excerpt(verses[0].index, word).replace(/^… | …$/g, "");
      expect(verses[0].text).toContain(excerpt);
    }
  // both spellings find the same verses, and the name of Allah isn't taken for "له"
  expect(quran.search("الرحمان").total).toBe(quran.search("الرحمن").total);
  expect(hafs.search("الله").total).toBeLessThan(hafs.search("له").total);
});

test("search: a verse copied from the mushaf finds itself", () => {
  for (const q of [quran, hafs])
    for (let i = 0; i < q.verseCount; i += 97)
      expect(q.search(q.data.uthmani[i], Infinity).verses.map((v) => v.index)).toContain(i);
});

test("search: a sura's name in either spelling", () => {
  expect(nameMatches("الرحمن", "الرحمان")).toBe(true);
  expect(nameMatches("الإسراء", "الاسرا")).toBe(true);
  expect(nameMatches("البقرة", "الرحمان")).toBe(false);
  expect(nameMatches("النساء", "ا ")).toBe(true);
  expect(nameMatches("يس", "")).toBe(false);
  // a mistake away, when asked for
  expect(nameMatches("البقرة", "البفرة")).toBe(false);
  expect(nameMatches("البقرة", "البفرة", true)).toBe(true);
  expect(nameMatches("النساء", "البفرة", true)).toBe(false);
});

test("search: got ready ahead, step by step, it finds the same; and only exact words when asked", () => {
  const ready = new Quran(quran.data);
  for (const _ of ready.readySearch());
  for (const _ of ready.readySimilar());
  const words = quran.data.today[quran.index(2, 255)].split(" ").slice(0, 4).join(" ");
  expect(ready.search(words)).toEqual(quran.search(words));
  expect(ready.similar(2, 48)).toEqual(quran.similar(2, 48));
  // a letter missing: the closest verses, unless only exact ones are asked for
  const mistyped = words.slice(0, 6) + words.slice(7);
  expect(quran.search(mistyped)).toMatchObject({ close: true });
  expect(quran.search(mistyped, 20, true)).toEqual({ total: 0, close: false, verses: [] });
});

test("excerpt: the verse as the mushaf writes it, cut around the words searched for", () => {
  const i = quran.index(2, 255);
  const written = quran.data.uthmani[i].split(" ");
  const w = normalizeArabic(quran.data.simple[i]).split(" ").filter(Boolean);
  if (written.length === w.length) {
    const middle = Math.floor(w.length / 2);
    const excerpt = quran.excerpt(i, w.slice(middle, middle + 2).join(" "));
    expect(excerpt.startsWith("… ")).toBe(true);
    expect(excerpt.endsWith(" …")).toBe(true);
    expect(excerpt).toContain(written.slice(middle, middle + 2).join(" "));
  }
  // a short verse whole, with nothing cut
  const short = quran.index(112, 1);
  expect(quran.excerpt(short)).toBe(quran.data.uthmani[short]);
});

test("similarity: 1 for the same word, less for each letter off, 0 for words far apart", () => {
  expect(similarity("abcde", "abcde")).toBe(1);
  expect(similarity("abcde", "abcdf")).toBeCloseTo(0.8);
  expect(similarity("abcdefgh", "ab")).toBe(0);
});
