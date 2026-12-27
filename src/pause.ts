// Whether the voice has paused, from how loud each moment is (app/ui/voice.ts, about twelve a second). The page
// reads on by it (app/ui/reciter.ts): a verse's last word is recognized before it's drawn out to its end, by 1.6 s
// as a rule and up to 5 s, and the page shouldn't turn over it. Pure: tests/pause.test.ts.

/** So far below the voice, a moment is quiet: of voiceLevel's 0 to 1, which is 40 dB. */
const BELOW = 0.35;
/** So many quiet moments in a row are a pause, 0.4 s: a letter's closing is shorter. */
const QUIET = 5;
/** What the voice's loudness falls by each moment, so that a voice grown softer isn't taken for a pause: 1 dB a second. */
const FADE = 0.002;

export class Pause {
  #loud = 0;
  #quiet = 0;

  /** A moment's loudness. */
  moment(level: number): void {
    this.#loud = Math.max(level, this.#loud - FADE);
    this.#quiet = level < this.#loud - BELOW ? this.#quiet + 1 : 0;
  }

  /** Whether the voice is quiet now, and has been for a moment. */
  get now(): boolean {
    return this.#quiet >= QUIET;
  }
}
