// What a reader recited wrong, from what Tilawa tells (app/ui/tilawa.ts): the words left out, changed or added, and
// the verses skipped (./trail.ts). A mark stays until its place is recited again, right this time: after going back
// in the same recitation, or in another one after a pause. A recitation (an Attempt) is told where the reader is and
// the mistakes heard, in the order they come, and only believes the ones where the reader is known to be
// (./steady.ts). The page draws the marks (app/ui/reciter.ts). Pure: tests/marks.test.ts.

import { Steady } from "./steady.ts";
import { after, type Heard, type Place, Trail } from "./trail.ts";

export type Kind = "wrong_word" | "omitted_word" | "added_word" | "skipped_passage";

/** Something recited wrong: a word of a verse (from 1), or all of it, skipped (null). */
export interface Mistake {
  verse: number;
  word: number | null;
  kind: Kind;
  /** Something was heard there, too unclear to say it's a mistake: a word to check. */
  unsure?: boolean;
}

/** A mistake kept: the recitation it was made in. */
interface Mark extends Mistake {
  made: Attempt;
  /** Its place is to be recited again: the reader went back before it. */
  again: boolean;
  /** And was, since. */
  redone: boolean;
}

/** The start of a run of words is told a word or two late. */
const LATE = 2;

export class Marks {
  readonly words: (verse: number) => number;
  readonly sura: (verse: number) => number;
  #marks = new Map<string, Mark>();
  /** The recitation under way, the only one listened to. */
  #now: Attempt | null = null;
  #attempts = 0;

  /** `words`: how many a verse has; `sura`: which one it's in. */
  constructor(words: (verse: number) => number, sura: (verse: number) => number) {
    this.words = words;
    this.sura = sura;
  }

  /** A recitation starts at `verse`; `seen`: whether a verse is on the page before the reader. */
  begin(verse: number, seen?: (verse: number) => boolean): Attempt {
    return (this.#now = new Attempt(this, `${++this.#attempts}`, verse, seen));
  }

  /** All forgotten, and what the recitation under way tells from now on too: its last sounds are still being heard. */
  clear(): void {
    this.#now = null;
    this.#marks.clear();
  }

  /** The mistakes in the mushaf's order; a word's in a verse skipped whole is that one's, and a word known to be wrong
   *  isn't one to check too; one to check is told once. */
  list(): Mistake[] {
    const all = [...this.#marks.values()];
    const skipped = new Set(all.filter((m) => m.word === null).map((m) => m.verse));
    const at = (m: Mistake) => `${m.verse}:${m.word}`;
    const told = new Set(all.filter((m) => !m.unsure).map(at));
    return all
      .filter((m) => m.word === null || !skipped.has(m.verse))
      .filter((m) => !m.unsure || (!told.has(at(m)) && told.add(at(m))))
      .map(({ verse, word, kind, unsure = false }) => ({ verse, word, kind, unsure }))
      .sort((a, b) => a.verse - b.verse || (a.word ?? 0) - (b.word ?? 0));
  }

  /** What an attempt changes: nothing once it's over. */
  of(attempt: Attempt): Map<string, Mark> | null {
    return attempt === this.#now ? this.#marks : null;
  }
}

export class Attempt {
  #all: Marks;
  #id: string;
  #steady: Steady;
  #trail: Trail;
  /** The first word heard: none before it was listened to. */
  #first: Place | null = null;
  /** The mistakes heard where the reader isn't known to be: told if the words there are theirs after all. */
  #waiting = new Map<string, Mistake>();

  constructor(all: Marks, id: string, verse: number, seen?: (verse: number) => boolean) {
    this.#all = all;
    this.#id = id;
    this.#steady = new Steady(all.words, verse, seen);
    this.#trail = new Trail(all.words, all.sura);
  }

  /** The word last heard, and the run it's in: whether the reader is there. */
  came(place: Heard): boolean {
    const marks = this.#all.of(this);
    if (!marks || !this.#steady.came(place)) return false;
    if (!this.#first || after(this.#first, place.from) < 0) this.#first = place.from;
    this.#settle(marks, place);
    const { skipped, back } = this.#trail.came(place);
    for (const [id, mark] of marks) {
      // gone back: to be recited again from there on
      if (back && this.#past(back, mark) <= 0) [mark.again, mark.redone] = [true, false];
      // a word left out or changed, and said after all: put right at once
      if (mark.kind !== "added_word" && mark.word !== null && this.#past(place, mark) === 0) marks.delete(id);
      else if (mark.again || mark.made !== this) {
        // recited again, and past it: right this time, or told anew
        mark.redone ||= this.#reached(place, mark);
        if (mark.redone && this.#past(place, mark) > 0) marks.delete(id);
      }
    }
    for (const verse of skipped)
      this.#mark(marks, `skipped ${verse}`, { verse, word: null, kind: "skipped_passage" });
    return true;
  }

  /** A mistake heard, told by `id`; it may come a little after the recitation is stopped. */
  mistake(id: string, mistake: Mistake): void {
    const marks = this.#all.of(this);
    if (!marks) return;
    // a word to check may come of looking for the place, before any is known
    const known = !mistake.unsure || this.#first !== null;
    if (known && this.#steady.near(mistake.verse)) this.#mark(marks, this.#name(id), mistake);
    else this.#waiting.set(id, mistake);
  }

  /** One taken back. */
  withdrawn(id: string): void {
    this.#waiting.delete(id);
    this.#all.of(this)?.delete(this.#name(id));
  }

  /** The checker numbers its own from the start in each recitation. */
  #name(id: string): string {
    return `${this.#id} ${id}`;
  }

  #mark(marks: Map<string, Mark>, id: string, mistake: Mistake): void {
    if (mistake.unsure && this.#first && this.#past(this.#first, mistake) > 0) return;
    marks.set(id, { ...mistake, made: this, again: false, redone: false });
  }

  /** The reader is known to be at `place`: a mistake waiting in the words that led there is theirs, any other was in a
   *  passage they never were in. */
  #settle(marks: Map<string, Mark>, { from, verse }: Heard): void {
    for (const [id, mistake] of this.#waiting)
      if (mistake.verse >= from.verse && mistake.verse <= verse) this.#mark(marks, this.#name(id), mistake);
    this.#waiting.clear();
  }

  /** How far `place` is past a mistake: more than 0, 0 at it, less than 0 before it. A verse skipped is past once its
   *  last word is said. */
  #past(place: Place, { verse, word }: Mistake): number {
    return (
      place.verse - verse || (word === null ? +(place.word >= this.#all.words(verse)) : place.word - word)
    );
  }

  /** Whether the run that came to `place` went through a mistake's word, or most of its verse. */
  #reached({ from, ...place }: Heard, { verse, word }: Mistake): boolean {
    const all = this.#all.words(verse);
    const began =
      from.verse < verse ||
      (from.verse === verse && (word === null ? (from.word - 1) * 2 < all : from.word <= word + LATE));
    return began && (place.verse > verse || (place.verse === verse && place.word >= (word ?? all / 2)));
  }
}
