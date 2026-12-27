// The words of another riwaya beside those of Hafs, which Tilawa names places and mistakes by (app/ui/tilawa.ts).
// The riwayat number their verses their own way and say some words otherwise, but nearly every word has its own in
// the other: Qalun and Hafs differ by three words in the whole Quran. So the two texts are laid side by side once,
// word by word, when the page's data is built (tools/build-data.ts: `pairWords`), and each word Tilawa names is
// that riwaya's own (`Words`), in its own verse. What's told in it is a word left out, changed or added, not how
// it's pronounced: where the riwaya has another word than Hafs, only leaving it out is a mistake Tilawa can tell.
// Pure: tests/words.test.ts.

import { normalizeArabic } from "./quran.ts";
import { wordsIn } from "./trail.ts";

/** A word of a mushaf, all counted from 1. */
export interface Word {
  surah: number;
  ayah: number;
  word: number;
}

/** The words of a sura, verse by verse, as they're written. */
export type Text = string[][];

export interface WordMap {
  /** How many words each verse has in Tilawa's text, sura by sura. */
  hafs: number[][];
  /** Where one text has words the other hasn't: [the word of Hafs it's at, how many Hafs has there, how many the
   *  riwaya has]; the words counted from 0 through the whole Quran. */
  gaps: [number, number, number][];
  /** The riwaya's words that aren't Hafs's (counted the same way): one heard otherwise there isn't a mistake. */
  others: number[];
  /** Those too short for Tilawa to tell from left out, their hamza eased: nothing is said of them. */
  eased: number[];
}

/** A hamza eased, as the Complex's text marks it at the start of a word. */
const EASED = /^[\u0876-\u0879\u0887]/;
/** With its hamza eased, a word of no more letters than this (أن، إذ) is hardly heard. */
const SHORT = 2;
/** A hamza, on its letter or alone. */
// oxlint-disable-next-line no-misleading-character-class -- the marks are looked for each on its own, on purpose
const HAMZA = /[\u0621-\u0626\u0654\u0655]/g;

/** A word by its consonants, whatever the spelling makes of its long vowels and hamzas. */
export function consonants(word: string): string {
  const letters = normalizeArabic(word).replace(/[^\u0621-\u064A]/g, "");
  return letters.slice(0, 1) + letters.slice(1).replace(/[اءوي]/g, "");
}

/** A word's hamzas among its consonants: how many, and where. */
const hamzas = (word: string): string =>
  word
    .replace(/\u0653/g, "")
    .normalize("NFC")
    .replace(HAMZA, "ء")
    .replace(/[^\u0621-\u064A]|[اوىيـ]/g, "");

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** A sura's words in both texts, in order: which goes with which (-1: none). */
function pairs(hafs: string[], own: string[]): [number, number][] {
  const [n, m] = [hafs.length, own.length];
  /** The texts never drift apart by more words than this. */
  const FAR = 12;
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  const from = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  cost[0][0] = 0;
  for (let i = 0; i <= n; i++)
    for (let j = Math.max(0, i - FAR); j <= Math.min(m, i + FAR); j++) {
      const way = (total: number, k: number) => {
        if (total < cost[i][j]) [cost[i][j], from[i][j]] = [total, k];
      };
      if (i && j) {
        const [a, b] = [hafs[i - 1], own[j - 1]];
        way(
          cost[i - 1][j - 1] + (a === b ? 0 : 0.1 + (1.6 * distance(a, b)) / Math.max(a.length, b.length)),
          0,
        );
      }
      if (i) way(cost[i - 1][j] + 1, 1);
      if (j) way(cost[i][j - 1] + 1, 2);
    }
  const found: [number, number][] = [];
  for (let i = n, j = m; i || j;) {
    const k = from[i][j];
    found.push([k === 2 ? -1 : i - 1, k === 1 ? -1 : j - 1]);
    if (k !== 2) i--;
    if (k !== 1) j--;
  }
  return found.reverse();
}

/** Tilawa's text of Hafs and a riwaya's own, sura by sura, laid side by side. */
export function pairWords(hafs: Text[], own: Text[]): WordMap {
  const map: WordMap = {
    hafs: hafs.map((sura) => sura.map((words) => words.length)),
    gaps: [],
    others: [],
    eased: [],
  };
  let [h, o] = [0, 0];
  hafs.forEach((sura, s) => {
    const [theirs, ours] = [sura.flat(), own[s].flat()];
    const [a, b] = [theirs.map(consonants), ours.map(consonants)];
    let gap: [number, number, number] | null = null;
    for (const [i, j] of pairs(a, b)) {
      if (i >= 0 && j >= 0) {
        gap = null;
        if (EASED.test(ours[j]) && normalizeArabic(ours[j]).length <= SHORT) map.eased.push(o);
        else if (a[i] !== b[j] || hamzas(theirs[i]) !== hamzas(ours[j])) map.others.push(o);
      } else {
        if (!gap) map.gaps.push((gap = [h, 0, 0]));
        gap[i >= 0 ? 1 : 2]++;
      }
      if (i >= 0) h++;
      if (j >= 0) o++;
    }
  });
  return map;
}

/** A sura's verses as another riwaya numbers them: for each, the verses of `there` its words go from and to. */
export function versesIn(sura: Text, there: Text): [number, number][] {
  const verses = (text: Text) => text.flatMap((words, k) => words.map(() => k + 1));
  const [here, others] = [verses(sura), verses(there)];
  const found = sura.map((): [number, number] => [0, 0]);
  let last = 1;
  for (const [i, j] of pairs(sura.flat().map(consonants), there.flat().map(consonants))) {
    if (j >= 0) last = others[j];
    if (i < 0) continue;
    const verse = found[here[i] - 1];
    if (!verse[0] && j >= 0) verse[0] = last;
    verse[1] = last;
  }
  // a verse without a word there (the basmala of the Fatiha): where it would be
  return found.map(([from, to]) => [from || to, to]);
}

/** The verses of a riwaya, as its page's data has them. */
interface Verses {
  uthmani: string[];
  suras: { start: number }[];
}

/** The words of each verse of a sura, the signs standing alone left out. */
export function textOf({ uthmani, suras }: Verses): Text[] {
  return suras.map(({ start }, s) =>
    uthmani.slice(start, suras[s + 1]?.start ?? uthmani.length).map((verse) => {
      const pieces = verse.split(" ");
      return wordsIn(verse).map((k) => pieces[k]);
    }),
  );
}

/** Words counted through the whole Quran, and back to their verse. */
class Count {
  /** The first word of each verse, and of the end; each verse's sura and number. */
  #first: number[] = [];
  #verse: { surah: number; ayah: number }[] = [];
  #sura: number[] = [];

  constructor(words: number[][]) {
    let at = 0;
    words.forEach((verses, s) => {
      this.#sura.push(this.#first.length);
      verses.forEach((count, a) => {
        this.#first.push(at);
        this.#verse.push({ surah: s + 1, ayah: a + 1 });
        at += count;
      });
    });
    this.#first.push(at);
  }

  of({ surah, ayah, word }: Word): number {
    return this.#first[this.#sura[surah - 1] + ayah - 1] + word - 1;
  }

  word(at: number): Word {
    let [low, high] = [0, this.#verse.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.#first[middle] <= at) low = middle;
      else high = middle - 1;
    }
    return { ...this.#verse[low], word: at - this.#first[low] + 1 };
  }
}

/** The words Tilawa names, as a riwaya's own. */
export class Words {
  #gaps: WordMap["gaps"];
  #hafs: Count;
  #own: Count;
  #others: Set<number>;
  #eased: Set<number>;

  constructor(map: WordMap, own: Verses) {
    this.#gaps = map.gaps;
    this.#hafs = new Count(map.hafs);
    this.#own = new Count(textOf(own).map((sura) => sura.map((words) => words.length)));
    this.#others = new Set(map.others);
    this.#eased = new Set(map.eased);
  }

  /** The riwaya's word, counted from 0; and whether it's there: where only Hafs has one, the word after it, or
   *  the one before at the end of a verse of Hafs. */
  #at(word: Word): { at: number; there: boolean } {
    const h = this.#hafs.of(word);
    let moved = 0;
    for (const [at, hafs, own] of this.#gaps) {
      if (at > h) break;
      if (h < at + hafs) return { at: at + moved + own, there: false };
      moved += own - hafs;
    }
    return { at: h + moved, there: true };
  }

  own(word: Word): Word {
    return this.#own.word(this.#at(word).at);
  }

  /** The verse of Hafs a verse of the riwaya starts in. */
  hafs(surah: number, ayah: number): { surah: number; ayah: number } {
    const o = this.#own.of({ surah, ayah, word: 1 });
    let moved = 0;
    for (const [at, hafs, own] of this.#gaps) {
      if (at + moved + own > o) break;
      moved += own - hafs;
    }
    const verse = this.#hafs.word(o - moved);
    return { surah: verse.surah, ayah: verse.ayah };
  }

  /** The riwaya's word a mistake is at; null when it isn't one there. */
  mistake(kind: string, word: Word): Word | null {
    const { at, there } = this.#at(word);
    if (!there || this.#eased.has(at)) return null;
    if (kind === "wrong_word" && this.#others.has(at)) return null;
    // what's added is told at the word after it
    if (kind === "added_word" && (this.#others.has(at) || this.#others.has(at - 1))) return null;
    return this.#own.word(at);
  }
}
