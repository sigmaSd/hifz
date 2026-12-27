// A verse of one mushaf in another, by its words: the riwayat number the verses differently (Ayat al-Kursi is one
// verse in Hafs, two in Qalun). A chat about another riwaya than the one shown keeps its own numbers, and what
// it names is opened at the same words in the mushaf shown, and what's looked at is told to it in its numbers
// (app/ui/main.ts). Pure: tests/words.test.ts.

import type { Quran } from "./quran.ts";
import { textOf, versesIn } from "./words.ts";

/** A sura's verses, as words. */
const words = ({ data }: Quran, sura: number) => {
  const { start, ayas } = data.suras[sura - 1];
  return textOf({ uthmani: data.uthmani.slice(start, start + ayas), suras: [{ start: 0 }] })[0];
};

export class Between {
  #from: Quran;
  #to: Quran;
  /** By sura: laying two side by side is done once. */
  #suras = new Map<number, [number, number][]>();

  constructor(from: Quran, to: Quran) {
    this.#from = from;
    this.#to = to;
  }

  /** Where verses `from` to `to` of a sura are in the other mushaf; null when there are none. */
  verses(sura: number, from: number, to = from): { from: number; to: number } | null {
    if (!this.#from.valid(sura, from)) return null;
    if (this.#from === this.#to) return { from, to };
    let there = this.#suras.get(sura);
    if (!there) this.#suras.set(sura, (there = versesIn(words(this.#from, sura), words(this.#to, sura))));
    return { from: there[from - 1][0], to: there[Math.min(Math.max(from, to), there.length) - 1][1] };
  }

  /** The same for a reference, 2:255 or 2:255-257. */
  ref(sura: number, from: number, to = from): string | null {
    const there = this.verses(sura, from, to);
    return there && `${sura}:${there.from}${there.to > there.from ? `-${there.to}` : ""}`;
  }
}
