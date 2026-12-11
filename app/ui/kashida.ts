// Kashida (tatweel): a printed mushaf's lines reach both edges of its frame because the calligrapher draws a few
// of each line's joins longer (كـتـب), not because its spaces are wider. A browser can't do that itself: the
// page fit (app/ui/fit.ts) asks here where a line's joins may be drawn longer, and puts the stroke there (ـ,
// U+0640) in an element of its own. On the screen only, never in the text: it can't be selected or copied
// (style.css), and search, quotes and the companion read the verses from quran.json, as the Complex wrote them.

import { normalizeArabic } from "../../src/quran.ts";

/** Letters that join the one after them. */
const JOINS_NEXT = /[ئبت-خس-غـ-هىيکگیۑ]/;
/** Letters that join the one before them (the alefs with a vowel attached too: the Complex's Qalun text). */
const JOINS_PREVIOUS = /[آ-غف-يٱکگیۑےࡰ-ࢂ]/;
/** Lam then one of these is one shape, lam-alef: not drawn apart. */
const ALEFS = /[آأإاٱࡰ-ࢂ]/;
/** What sits on a letter (vowels, signs, small letters, the Complex's round dots): a stroke goes after them. */
// oxlint-disable-next-line no-misleading-character-class -- marks listed one by one, on purpose
const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭࢇ࢈࢘-࢟࣊-ࣿ]/;

/**
 * Where a stroke may go in `text` (a piece of a line), word by word: offsets into `text` after a letter that
 * joins the next and its marks, before a letter it joins; the word's last join first (where calligraphers draw
 * one). Lam-alef stays one shape, and the name of Allah is left as it is written.
 */
export function joins(text: string): number[][] {
  const out: number[][] = [];
  let start = 0;
  for (const word of text.split(/([  ]+)/)) {
    if (word.trim() && !normalizeArabic(word).includes("لله")) {
      const places: number[] = [];
      for (let i = 0; i < word.length; i++) {
        if (!JOINS_NEXT.test(word[i])) continue;
        let j = i + 1;
        while (j < word.length && MARKS.test(word[j])) j++;
        if (j < word.length && JOINS_PREVIOUS.test(word[j]) && !(word[i] === "ل" && ALEFS.test(word[j])))
          places.push(start + j);
      }
      if (places.length) out.push(places.reverse());
    }
    start += word.length;
  }
  return out;
}

/**
 * `strokes` shared over a line's words (each word's places, as joins() gives them): one to each word in turn,
 * at its last join, then its one before; at most `most` at one place. How many go at each place; fewer than
 * asked when the words have no more room.
 */
export function share<T>(words: T[][], strokes: number, most = 3): Map<T, number> {
  const out = new Map<T, number>();
  for (let round = 0; strokes > 0; round++) {
    let gave = false;
    for (const places of words) {
      const place = places[Math.floor(round / most)];
      if (place === undefined || strokes <= 0) continue;
      out.set(place, (out.get(place) ?? 0) + 1);
      strokes--;
      gave = true;
    }
    if (!gave) break;
  }
  return out;
}
