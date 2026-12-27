// Following someone who recites aloud, so that the mushaf goes along (app/ui/reciter.ts): the last seconds heard
// are written down by a speech model again and again, and each time their words are aligned with the words around
// the place reached, their end saying where the reciter is now. A verse repeated, or taken again from a little
// before, is near enough to be found the same way; when nothing near fits for a while, the whole mushaf is
// searched, and the place moves only when one stands out. Heard wrong or not at all, the place just stays: what
// the model writes isn't sure enough to tell a mistake from a word misheard, so none is ever pointed out.
// Pure and synchronous, like src/recite.ts, whose words' likeness it uses.

import { normalizeArabic, type Quran } from "./quran.ts";
import { type Likened, Likeness, matchScore } from "./recite.ts";

/** Where the reciter is after some words were heard. */
export interface Followed {
  /** The verse being recited (index in the mushaf). */
  verse: number;
  /** How many of its words are left to recite (0: it's done, whatever comes next), and how many it has. */
  left: number;
  words: number;
  /** Whether what was just heard fits somewhere: false while silent, unclear, or somewhere not found yet. */
  sure: boolean;
}

/** A word heard that isn't there, or one of the mushaf's not heard (src/recite.ts's, as is the rest). */
const GAP = -0.8;
/** What the first word of those heard counts, and the last: the latest say best where the reciter is (a verse
 *  taken again at once, when the next one begins alike). */
const FIRST_WEIGHT = 0.6;
const LAST_WEIGHT = 1.4;
/** How far from the place reached the words are looked for, in words: back (a verse taken again) and ahead. */
const BACK = 90;
const AHEAD = 60;
/** What a place costs for being far from the one expected, per word: between two alike, the nearest. */
const FAR = 0.012;
/** And for being behind: going back needs clearer words than going on. */
const BEHIND = 0.8;
/** The fit needed near the place reached: in words, and as a share of those heard. */
const NEAR_WORDS = 1.8;
const NEAR_SHARE = 0.4;
/** How much better than that on the page the reader turned to meanwhile. */
const SHOWN_MORE = 1;
/** The fit needed anywhere else, its lead over the next place, and how many times unsure before looking there. */
const ANYWHERE_WORDS = 4;
const ANYWHERE_LEAD = 1.5;
const UNSURE = 3;

export class Follower {
  /** Every word of the mushaf in order (the basmalas between suras too), as an index into #vocab. */
  #stream: Int32Array;
  #verseOf: Int32Array;
  /** The first word of each verse in #stream, and the one after the last verse's end. */
  #starts: Int32Array;
  #likeness: Likeness;
  /** The last word recited (an index in #stream); before the first one, the word before it. */
  #at = -1;
  #unsure = 0;
  /** Nothing followed yet: the reciter may start anywhere near. */
  #started = false;

  constructor(quran: Quran) {
    const ids = new Map<string, number>();
    const stream: number[] = [];
    const verseOf: number[] = [];
    const starts: number[] = [];
    const add = (text: string, verse: number) => {
      for (const word of normalizeArabic(text).split(" ")) {
        if (!word) continue;
        let id = ids.get(word);
        if (id === undefined) ids.set(word, (id = ids.size));
        stream.push(id);
        verseOf.push(verse);
      }
    };
    for (let i = 0; i < quran.verseCount; i++) {
      const { sura, aya } = quran.ref(i);
      // recited before each sura but the first (its first verse, or none) and the ninth
      if (aya === 1 && sura !== 1 && sura !== 9) add(quran.data.basmala, i);
      starts.push(stream.length);
      add(quran.data.simple[i], i);
    }
    starts.push(stream.length);
    this.#stream = Int32Array.from(stream);
    this.#verseOf = Int32Array.from(verseOf);
    this.#starts = Int32Array.from(starts);
    this.#likeness = new Likeness([...ids.keys()]);
  }

  /** The recitation is expected from verse `index` (it's found if it starts elsewhere). */
  start(index: number): void {
    this.#at = this.#starts[index] - 1;
    this.#unsure = 0;
    this.#started = false;
  }

  /** The words of the last seconds (`text`), written down by the speech model: where the reciter is now. Not
   *  found near, it's looked for from the first to the last verse of `shown`, the page turned to meanwhile. */
  heard(text: string, shown: [number, number] | null = null): Followed {
    const words = normalizeArabic(text).split(" ").filter(Boolean);
    if (words.length === 0) return this.#place(false);
    const single = words.map((w) => this.#likeness.of(w));
    const joined = words.map((w, k) => (k > 0 ? this.#likeness.of(words[k - 1] + w) : null));
    const enough = Math.max(NEAR_WORDS, NEAR_SHARE * words.length);
    const near = this.#best(single, joined, this.#at - BACK, this.#at + 1 + AHEAD, (c) => {
      const far = c - this.#at;
      return this.#started && far < 0 ? BEHIND - far * FAR : Math.abs(far) * FAR;
    });
    if (near.score >= enough) return this.#go(near.word);
    if (shown) {
      const there = this.#best(single, joined, this.#starts[shown[0]], this.#starts[shown[1] + 1], () => 0);
      if (there.score >= enough + SHOWN_MORE) return this.#go(there.word);
    }
    this.#unsure++;
    if (this.#unsure >= UNSURE) {
      const place = this.#anywhere(single, joined, words.length);
      if (place >= 0) return this.#go(place);
    }
    return this.#place(false);
  }

  /** The word from `from` to `to` that what was heard fits best ending at, less what each costs. */
  #best(
    single: Likened[],
    joined: (Likened | null)[],
    from: number,
    to: number,
    cost: (word: number) => number,
  ): { word: number; score: number } {
    const first = Math.max(0, from);
    const fit = this.#align(single, joined, first, Math.min(this.#stream.length, to));
    let best = { word: -1, score: 0 };
    fit.forEach((score, k) => {
      const less = score - cost(first + k);
      if (less > best.score) best = { word: first + k, score: less };
    });
    return best;
  }

  #go(word: number): Followed {
    this.#at = word;
    this.#unsure = 0;
    this.#started = true;
    return this.#place(true);
  }

  #place(sure: boolean): Followed {
    // nothing recited yet: the verse expected
    const word = this.#started ? this.#at : this.#at + 1;
    const verse = this.#verseOf[word];
    const end = this.#starts[verse] + this.#wordsOf(verse) - 1;
    return { verse, left: end - this.#at, words: this.#wordsOf(verse), sure };
  }

  #wordsOf(verse: number): number {
    // up to the next verse's words, or the basmala before them
    let end = this.#starts[verse + 1];
    while (this.#verseOf[end - 1] !== verse) end--;
    return end - this.#starts[verse];
  }

  /** The one place in the whole mushaf the words end at, or -1 when none fits or several do. */
  #anywhere(single: Likened[], joined: (Likened | null)[], heard: number): number {
    const all = this.#align(single, joined, 0, this.#stream.length);
    let best = 0;
    for (let c = 1; c < all.length; c++) if (all[c] > all[best]) best = c;
    if (all[best] < Math.max(ANYWHERE_WORDS, NEAR_SHARE * heard)) return -1;
    for (let c = 0; c < all.length; c++)
      if (Math.abs(c - best) > heard && all[best] - all[c] < ANYWHERE_LEAD) return -1;
    return best;
  }

  /**
   * The words heard (rows) against #stream from `from` to `to` (columns), as src/recite.ts aligns them, but each
   * alignment ends at the last word heard: for each word of the mushaf, how well what was heard fits ending there.
   */
  #align(single: Likened[], joined: (Likened | null)[], from: number, to: number): Float32Array {
    const m = to - from;
    let prev2 = new Float32Array(m + 1);
    let prev = new Float32Array(m + 1);
    let cur = new Float32Array(m + 1);
    for (let r = 0; r < single.length; r++) {
      const sim = single[r];
      const pair = joined[r];
      const n = single.length;
      const weight = n > 1 ? FIRST_WEIGHT + ((LAST_WEIGHT - FIRST_WEIGHT) * r) / (n - 1) : 1;
      cur[0] = 0;
      for (let c = 1; c <= m; c++) {
        const word = this.#stream[from + c - 1];
        let score = prev[c - 1] + weight * matchScore(sim.to(word));
        if (pair && r >= 1)
          score = Math.max(score, prev2[c - 1] + weight * (matchScore(pair.to(word)) + 0.5));
        // a word heard that isn't there, one of the mushaf's not heard, or what was heard so far left out
        cur[c] = Math.max(0, score, prev[c] + weight * GAP, cur[c - 1] + weight * GAP);
      }
      [prev2, prev, cur] = [prev, cur, prev2];
    }
    return prev.slice(1);
  }
}
