// The verses a recitation searched for could be, while Tilawa isn't sure yet (app/ui/picker.ts shows them): it names
// three places at most, but the words heard may be said in many verses (a refrain): all those that have them.

import type { Quran, Verse } from "./quran.ts";
import { wordsIn } from "./trail.ts";

/** Words heard at a place, the first and the last, as Tilawa names them (all from 1). */
export interface Span {
  from: { surah: number; ayah: number; word: number };
  to: { surah: number; ayah: number; word: number };
}

/** Heard for fewer words than this, it could be nearly anywhere. */
const MIN_WORDS = 2;

/** The verses that fit what was heard, `spans` the places it could be, best first; at most `limit`, all counted. */
export function fitting(quran: Quran, spans: Span[], limit: number): { verses: Verse[]; total: number } {
  const [best] = spans;
  if (!best) return { verses: [], total: 0 };
  const verses = [...new Set(spans.map(({ from }) => quran.index(from.surah, from.ayah)))];
  let total = verses.length;
  if (best.from.surah === best.to.surah && best.from.ayah === best.to.ayah) {
    if (best.to.word - best.from.word + 1 < MIN_WORDS) return { verses: [], total: 0 };
    const text = quran.data.uthmani[verses[0]];
    const pieces = text.split(" ");
    const words = wordsIn(text).map((k) => pieces[k]);
    const same = quran.search(words.slice(best.from.word - 1, best.to.word).join(" "), limit, true);
    const known = new Set(verses);
    const others = same.verses.filter((v) => !known.has(v.index));
    // those found that are named too are counted once (one past `limit` isn't known to be)
    total += same.total - (same.verses.length - others.length);
    verses.push(...others.map((v) => v.index));
  }
  return { verses: verses.slice(0, limit).map((index) => quran.verse(index)), total };
}
