// Whether the reader is really where Tilawa hears them (app/ui/reciter.ts). The basmala before a sura may be taken for
// the one inside a verse (27:30), the letters six suras open with, repeated, for another sura's, and the page went
// there. So what is near the place known is followed at once, and what is far only once it has gone on for some
// words there: a reader who really went elsewhere is followed a few seconds later. Pure: tests/steady.test.ts.

import { after, type Place } from "./trail.ts";

/** Near: this many verses away at most, either way. */
const NEAR = 10;
/** Far: followed from this many words heard there in a row. */
const ENOUGH = 12;

export class Steady {
  #words: (verse: number) => number;
  #seen: (verse: number) => boolean;
  /** The verse the reader is known to be at. */
  #verse: number;

  /** `words`: how many a verse has; `verse`: where the reader starts; `seen`: whether a verse is on the page they
   *  have before them, which is near too. */
  constructor(
    words: (verse: number) => number,
    verse: number,
    seen: (verse: number) => boolean = () => false,
  ) {
    this.#words = words;
    this.#seen = seen;
    this.#verse = verse;
  }

  near(verse: number): boolean {
    return Math.abs(verse - this.#verse) <= NEAR || this.#seen(verse);
  }

  /** The last word heard, and the first of its run: whether the reader is there. */
  came({ from, ...place }: Place & { from: Place }): boolean {
    if (!this.near(place.verse) && this.#between(from, place) < ENOUGH) return false;
    this.#verse = place.verse;
    return true;
  }

  /** The words from `a` to `b`, both counted. */
  #between(a: Place, b: Place): number {
    if (after(a, b) < 0) return 0;
    let words = b.word - a.word + 1;
    for (let verse = a.verse; verse < b.verse && words < ENOUGH; verse++) words += this.#words(verse);
    return words;
  }
}
