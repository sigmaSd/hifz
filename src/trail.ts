// Where a recitation went, word by word, as Tilawa heard it (app/ui/tilawa.ts), and the verses passed over in it.
// Tilawa points out the words of a passage left out or changed, but a reader who jumps some verses ahead is just
// followed there: the jump is found here, from the places and their times. A word is told a moment after it's
// said, and right after a jump the words expected may be taken as heard: so where the reader left off is where
// they were when the run after it started. And a passage unheard (a noise, the phone covered) isn't one left
// out: verses are said to be skipped only when there wasn't the time to recite them. Pure: tests/trail.test.ts.

/** A place heard: the last word recited, and the first of the run it's in (words told apart by a jump are in
 *  another run), each a verse (its index in the mushaf) and a word in it, from 1. `at`: ms since the start. */
export interface Heard extends Place {
  from: Place;
  at: number;
}
export interface Place {
  verse: number;
  word: number;
}

/** How far `b` is after `a`: more than 0, 0 at the same word, less than 0 before it. */
export const after = (a: Place, b: Place): number => b.verse - a.verse || b.word - a.word;

/** A letter: what tells a word from a sign standing alone (a hizb's, a prostration's). */
const LETTER = /[\u0621-\u064A\u0671-\u06D3\u0870-\u0882]/;

/** Where a verse's words are among its text's pieces, split at the spaces: some are signs, not words. */
export function wordsIn(text: string): number[] {
  return text.split(" ").flatMap((piece, k) => (LETTER.test(piece) ? [k] : []));
}

/** A longer way ahead than this many verses is going elsewhere, not skipping some. */
const MOST = 10;
/** Skipped: less than this much of the time their words would have taken went by. */
const TOO_SOON = 0.5;
/** The places the reader's pace is taken from, and how many of them it takes. */
const KEPT = 40;
const ENOUGH = 6;

export class Trail {
  #words: (verse: number) => number;
  #sura: (verse: number) => number;
  #places: Heard[] = [];

  /** `words`: how many a verse has; `sura`: which one it's in. */
  constructor(words: (verse: number) => number, sura: (verse: number) => number) {
    this.#words = words;
    this.#sura = sura;
  }

  /** The reader is at `place`: the verses they skipped to come there, and where they went back to, to recite again
   *  from (null: they went on). */
  came(place: Heard): { skipped: number[]; back: Place | null } {
    const last = this.#places.at(-1);
    this.#places.push(place);
    if (this.#places.length > KEPT) this.#places.shift();
    if (!last) return { skipped: [], back: null };
    // another run: its start may be told a word or two late, then put right
    if (after(last.from, place.from) !== 0) {
      const back = after(place.from, last) >= 0 ? place.from : null;
      return { skipped: back ? [] : this.#skipped(place, last), back };
    }
    // the same one, a verse taken again at once; a word back is only a place told a little too soon
    const far = place.verse < last.verse || last.word - place.word > 1;
    return { skipped: [], back: after(place, last) > 0 && far ? place : null };
  }

  /** Whether most of a place's verse was recited before the run it's in: begun again, then left for the next one, that
   *  verse isn't skipped. */
  #saidBefore({ verse, from: again }: Heard): boolean {
    const half = this.#words(verse) / 2;
    return this.#places.some(
      ({ from, ...p }) =>
        after(from, again) !== 0 &&
        p.verse === verse &&
        p.word >= half &&
        (from.verse < verse || from.word - 1 < half),
    );
  }

  /** What a word takes the reader, in ms: the middle one of the times between those heard one after the other
   *  (the pauses at the verses' ends don't count); null when too few were heard. */
  #pace(): number | null {
    const times: number[] = [];
    for (let k = 1; k < this.#places.length; k++) {
      const [a, b] = [this.#places[k - 1], this.#places[k]];
      const on = this.#between(a, b);
      if (on > 0 && on <= 3) times.push((b.at - a.at) / on);
    }
    if (times.length < ENOUGH) return null;
    return times.sort((a, b) => a - b)[times.length >> 1];
  }

  /** How many words `b` is after `a`. */
  #between(a: Place, b: Place): number {
    if (b.verse < a.verse) return -this.#between(b, a);
    let words = b.word - a.word;
    for (let v = a.verse; v < b.verse; v++) words += this.#words(v);
    return words;
  }

  #skipped(place: Heard, last: Heard): number[] {
    const { from } = place;
    const pace = this.#pace();
    if (pace === null || from.verse <= last.from.verse) return [];
    // when the run started: its words so far, at the reader's pace
    const began = place.at - (this.#between(from, place) + 1) * pace;
    const left = this.#places.findLast((p) => p !== place && p.at <= began) ?? this.#places[0];
    if (this.#sura(left.verse) !== this.#sura(from.verse)) return [];
    // the verses told word by word to their end were recited, whatever the time says: it's only an estimate
    const said = this.#saidBefore(last);
    const told = said || last.word >= this.#words(last.verse) ? last.verse : last.verse - 1;
    // but the verse barely begun: its first word was expected, more than heard
    const barely = !said && last.word * 2 < this.#words(last.verse);
    const verses: number[] = [];
    let words = 0;
    for (
      let v = barely && left.verse === last.verse ? last.verse : Math.max(left.verse, told) + 1;
      v < from.verse;
      v++
    ) {
      verses.push(v);
      words += this.#words(v);
    }
    if (verses.length > MOST) return [];
    if (began - left.at <= words * pace * TOO_SOON) return verses;
    // stopped for a moment before the jump, there was time for them all: not for the words after the last one told,
    // though
    const unheard = this.#between(last, from) - 1;
    if (began - last.at > unheard * pace * TOO_SOON) return [];
    return verses.filter((v) => (barely ? v >= last.verse : v > last.verse));
  }
}
