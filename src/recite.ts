// Finding the verse someone recites, from what a speech model heard so far (app/ui/picker.ts listens and asks
// again every few seconds): the words heard are aligned against the whole mushaf as one stream of words
// (local alignment, Smith–Waterman), so a recitation that starts mid-verse or runs on into the next verses is
// found too, and similar verses (mutashabihat) stay candidates until a word tells them apart. Recognition is
// imperfect, more so for recitation: a word is a match when its letters are close enough (edit distance), a
// word heard or missed costs a little, and two words heard as one, or one as two, still match.
// A leading isti'adha or basmala is set aside: said before nearly any recitation, it would point at the few
// verses that contain it. Pure and synchronous: the page and the tests use the same code.

import { normalizeArabic, type Quran, type Verse } from "./quran.ts";

/** What has been heard so far could be these verses, best first; `one` once only one is left. */
export interface Heard {
  /** The verses a recitation could start at, best first, with how well what was heard fits (≈ words). */
  candidates: { verse: Verse; score: number }[];
  /** The verse, once it's clear: the best fits by MARGIN more than any other start, and by MIN_WORDS at least. */
  one: Verse | null;
  /** How many verses still fit, listed or not: those the best leads by less than MARGIN. */
  fits: number;
  /** The words heard, normalized, without a leading isti'adha or basmala: what was matched. */
  words: string[];
}

/** How much the best candidate must lead the next one, in words, to be the one. */
const MARGIN = 2;
/** How much of a verse must be heard before it can be the one, in words. */
const MIN_WORDS = 3;
/** Below this similarity two words don't match (1 - edit distance / longer length). */
const CLOSE = 0.6;
/** A word heard that isn't in the verse, or a verse's word not heard. */
const GAP = -0.8;
const MISMATCH = -1;

/** The isti'adha (not a verse: said before reciting), as normalized words. */
const ISTIADHA = normalizeArabic("أعوذ بالله من الشيطان الرجيم").split(" ");

export class Recitation {
  #quran: Quran;
  /** Every word of the mushaf in order, as an index into #vocab. */
  #stream: Int32Array;
  /** The verse of each word of #stream. */
  #verseOf: Int32Array;
  #likeness: Likeness;
  /** The basmala as this mushaf writes it, as normalized words. */
  #basmala: string[];

  constructor(quran: Quran) {
    this.#quran = quran;
    const ids = new Map<string, number>();
    const stream: number[] = [];
    const verseOf: number[] = [];
    for (let i = 0; i < quran.verseCount; i++)
      for (const word of normalizeArabic(quran.data.simple[i]).split(" ")) {
        if (!word) continue;
        let id = ids.get(word);
        if (id === undefined) ids.set(word, (id = ids.size));
        stream.push(id);
        verseOf.push(i);
      }
    this.#stream = Int32Array.from(stream);
    this.#verseOf = Int32Array.from(verseOf);
    this.#likeness = new Likeness([...ids.keys()]);
    this.#basmala = normalizeArabic(quran.data.basmala).split(" ").filter(Boolean);
  }

  /** Where `text` (what a speech model heard, from the start of the recitation) could be from. */
  heard(text: string, limit = 8): Heard {
    const words = strip(normalizeArabic(text).split(" ").filter(Boolean), [ISTIADHA, this.#basmala]);
    if (words.length === 0) return { candidates: [], one: null, fits: 0, words };
    // each word heard, and each pair of them (heard as two, written as one), against the mushaf's words
    const single = words.map((w) => this.#likeness.of(w));
    const joined = words.map((w, k) => (k > 0 ? this.#likeness.of(words[k - 1] + w) : null));
    const best = this.#align(single, joined);
    const candidates = [...best]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([i, score]) => ({ verse: this.#quran.verse(i), score: Math.round(score * 10) / 10 }));
    const [first, second] = candidates;
    const one =
      first && first.score >= MIN_WORDS && (!second || first.score - second.score >= MARGIN)
        ? first.verse
        : null;
    let fits = 0;
    for (const score of best.values()) if (first && first.score - score < MARGIN) fits++;
    return { candidates, one, fits, words };
  }

  /**
   * Local alignment of the words heard (rows) against the whole stream (columns), two rows kept at a time
   * (three: a pair of words heard reaches back two rows). Returns, for each verse an alignment starts in, the
   * best score of one that does.
   */
  #align(single: Likened[], joined: (Likened | null)[]): Map<number, number> {
    const n = single.length;
    const m = this.#stream.length;
    let prev2 = new Float32Array(m + 1);
    let prev = new Float32Array(m + 1);
    let cur = new Float32Array(m + 1);
    let startPrev2 = new Int32Array(m + 1).fill(-1);
    let startPrev = new Int32Array(m + 1).fill(-1);
    let startCur = new Int32Array(m + 1).fill(-1);
    const best = new Map<number, number>();
    for (let r = 1; r <= n; r++) {
      const sim = single[r - 1];
      const pair = joined[r - 1];
      cur[0] = 0;
      startCur[0] = -1;
      for (let c = 1; c <= m; c++) {
        const word = this.#stream[c - 1];
        // the word heard is this word of the mushaf
        let score = prev[c - 1] + matchScore(sim.to(word));
        let start = prev[c - 1] > 0 ? startPrev[c - 1] : c - 1;
        // or with the word before it, heard as two words where the mushaf has one
        if (pair && r >= 2) {
          const s = prev2[c - 1] + matchScore(pair.to(word)) + 0.5;
          if (s > score) {
            score = s;
            start = prev2[c - 1] > 0 ? startPrev2[c - 1] : c - 1;
          }
        }
        // a word heard that isn't there
        if (prev[c] + GAP > score) {
          score = prev[c] + GAP;
          start = startPrev[c];
        }
        // a word of the mushaf not heard
        if (cur[c - 1] + GAP > score) {
          score = cur[c - 1] + GAP;
          start = startCur[c - 1];
        }
        if (score <= 0) {
          cur[c] = 0;
          startCur[c] = -1;
          continue;
        }
        cur[c] = score;
        startCur[c] = start;
        if (score >= 1 && start >= 0) {
          const verse = this.#verseOf[start];
          if (score > (best.get(verse) ?? 0)) best.set(verse, score);
        }
      }
      [prev2, prev, cur] = [prev, cur, prev2];
      [startPrev2, startPrev, startCur] = [startPrev, startCur, startPrev2];
    }
    return best;
  }
}

/** The words heard whose likeness to the mushaf's is kept: the last ones are heard again and again (each second,
 *  the last seconds), and each takes 57 KB. Keeping them all took 100 MB within 1200 words. */
const KEPT = 256;

/** How alike the words heard are to the mushaf's distinct words (`vocab`), each worked out once it's asked for. */
export class Likeness {
  #vocab: string[];
  /** The latest last. */
  #kept = new Map<string, Likened>();

  constructor(vocab: string[]) {
    this.#vocab = vocab;
  }

  of(word: string): Likened {
    let likened = this.#kept.get(word);
    if (likened) this.#kept.delete(word); // set again below: the latest
    else {
      likened = new Likened(word, this.#vocab);
      if (this.#kept.size >= KEPT) this.#kept.delete(this.#kept.keys().next().value!);
    }
    this.#kept.set(word, likened);
    return likened;
  }
}

/** A word heard, and its similarity to each of the mushaf's words. */
export class Likened {
  #word: string;
  #vocab: string[];
  /** -1: not worked out yet. */
  #to: Float32Array;

  constructor(word: string, vocab: string[]) {
    this.#word = word;
    this.#vocab = vocab;
    this.#to = new Float32Array(vocab.length).fill(-1);
  }

  to(k: number): number {
    const known = this.#to[k];
    return known >= 0 ? known : (this.#to[k] = similarity(this.#word, this.#vocab[k]));
  }
}

/** A word's match: +1 for the same word, less the further its letters, MISMATCH below CLOSE. */
export const matchScore = (sim: number) => (sim >= CLOSE ? 2 * sim - 1 : MISMATCH);

/** 1 for the same word, 0 for nothing in common: 1 - edit distance / the longer one's length. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const longer = Math.max(a.length, b.length);
  // too different in length to reach CLOSE: not worth the distance
  if (Math.abs(a.length - b.length) > longer * (1 - CLOSE)) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let x = 1; x <= a.length; x++) {
    const cur = [x];
    for (let y = 1; y <= b.length; y++)
      cur[y] = Math.min(prev[y] + 1, cur[y - 1] + 1, prev[y - 1] + (a[x - 1] === b[y - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[b.length] / longer;
}

/** The words heard without a leading isti'adha and basmala (each when most of its words are there, in order). */
function strip(words: string[], phrases: string[][]): string[] {
  let rest = words;
  for (const phrase of phrases) {
    let k = 0;
    let found = 0;
    for (const word of phrase) {
      if (k < rest.length && similarity(rest[k], word) >= CLOSE) {
        k++;
        found++;
      }
    }
    if (found >= phrase.length - 1 && k > 0) rest = rest.slice(k);
  }
  return rest;
}
