// The Quran in today's spelling, verse by verse in a riwaya's own numbering, for its search (src/quran.ts search):
// people type "الصلاة", the mushaf writes الصلوٰة. The words are Tanzil's (quran-simple-clean.txt, Hafs), copied as
// they are: only where a verse starts changes with the count. Searched, never shown: what the reader sees is always
// the mushaf's own text.
//
// Hafs's verses are Tanzil's. Another riwaya divides the suras otherwise and reads some words otherwise, so its
// words are aligned with Tanzil's, sura by sura, each of Tanzil's going to the verse of the word it falls on.
// Done once, when the mushaf is built (src/data.ts buildQuran).

import { normalizeArabic, type QuranData } from "./quran.ts";
import { similarity } from "./likeness.ts";

/** How far from the diagonal two words may be and still be matched: suras differ by few words. */
const BAND = 24;
/** What a word without its match costs. */
const GAP = -0.6;
/** The ways on in an alignment: how many words of each text it takes. */
const STEPS = [
  [1, 1],
  [2, 1],
  [1, 2],
  [1, 0],
  [0, 1],
];

/** A word without the letters the two spellings differ by most, to compare them. */
const bare = (word: string) => normalizeArabic(word).replace(/[اء]/g, "") || word;

/** Tanzil's text: each sura's verses, as words. */
function verses(tanzil: string): string[][][] {
  const suras: string[][][] = [];
  for (const line of tanzil.split("\n")) {
    const [, sura, aya, text] = line.match(/^(\d+)\|(\d+)\|(.+)$/) ?? [];
    if (!text) continue;
    (suras[Number(sura) - 1] ??= [])[Number(aya) - 1] = text.trim().split(/\s+/);
  }
  return suras;
}

/** For each word of `a`, the word of `b` it falls on: the alignment of the two that matches the most. */
function align(a: string[], b: string[]): number[] {
  const [n, m] = [a.length, b.length];
  const width = 2 * BAND + 1;
  const left = (i: number) => Math.round((i * m) / n) - BAND;
  const score = new Float32Array((n + 1) * width).fill(-Infinity);
  const from = new Uint8Array((n + 1) * width);
  const at = (i: number, j: number) => {
    const k = j - left(i);
    return i < 0 || j < 0 || k < 0 || k >= width ? -1 : i * width + k;
  };
  // the words as numbers: the same pair is compared once
  const ids = new Map<string, number>();
  const id = (word: string) => ids.get(word) ?? (ids.set(word, ids.size), ids.size - 1);
  const [x, y] = [a.map(id), b.map(id)];
  const known = new Map<number, number>();
  const match = (i: number, j: number) => {
    if (x[i] === y[j]) return 1;
    const pair = x[i] * 65536 + y[j];
    let s = known.get(pair);
    if (s === undefined) known.set(pair, (s = 2 * similarity(a[i], b[j]) - 1));
    return s;
  };
  /** One word written as two on the other side ("يا أيها", one word in the mushaf). */
  const joined = (one: string, two: string, words: string) =>
    one.length + two.length === words.length && words.startsWith(one) && words.endsWith(two);
  for (let i = 0; i <= n; i++)
    for (let j = Math.max(0, left(i)); j <= Math.min(m, left(i) + width - 1); j++) {
      const cell = at(i, j);
      if (i === 0 && j === 0) score[cell] = 0;
      const step = (k: number, gain: number) => {
        const before = at(i - STEPS[k][0], j - STEPS[k][1]);
        if (before < 0 || score[before] + gain <= score[cell]) return;
        score[cell] = score[before] + gain;
        from[cell] = k;
      };
      if (i && j) step(0, match(i - 1, j - 1));
      if (i > 1 && j && joined(a[i - 2], a[i - 1], b[j - 1])) step(1, 1.5);
      if (i && j > 1 && joined(b[j - 2], b[j - 1], a[i - 1])) step(2, 1.5);
      if (i) step(3, GAP);
      if (j) step(4, GAP);
    }
  const on: number[] = [];
  let [i, j] = [n, m];
  while (i > 0) {
    const [di, dj] = STEPS[from[at(i, j)]];
    for (let k = 1; k <= di; k++) on[i - k] = Math.min(m - 1, dj ? j - 1 : j);
    [i, j] = [i - di, j - dj];
  }
  return on;
}

/** Each verse of `data` in today's spelling, from Tanzil's text. */
export function inTodaysSpelling(
  data: Pick<QuranData, "riwaya" | "basmala" | "suras" | "simple">,
  tanzil: string,
): string[] {
  const out: string[] = [];
  const basmala = normalizeArabic(data.basmala);
  verses(tanzil).forEach((theirs, s) => {
    const { start, ayas } = data.suras[s];
    // the basmala above a sura isn't part of its first verse, but where the riwaya counts it as one
    const first = normalizeArabic(theirs[0].slice(0, 4).join(" ")) === basmala;
    const above = first && data.simple[start] !== basmala;
    const words = theirs.map((verse, k) => (k === 0 && above ? verse.slice(4) : verse));
    if (data.riwaya === "hafs") {
      if (theirs.length !== ayas)
        throw new Error(`Tanzil's sura ${s + 1}: ${theirs.length} verses, not ${ayas}`);
      out.push(...words.map((verse) => verse.join(" ")));
      return;
    }
    const flat = words.flat();
    const ours: string[] = [];
    const verseOf: number[] = [];
    for (let v = 0; v < ayas; v++)
      for (const word of data.simple[start + v].split(" "))
        if (word) {
          ours.push(bare(word));
          verseOf.push(v);
        }
    const found: string[][] = Array.from({ length: ayas }, () => []);
    align(flat.map(bare), ours).forEach((j, k) => found[verseOf[j]].push(flat[k]));
    found.forEach((verse, v) => {
      if (!verse.length) throw new Error(`${data.riwaya} ${s + 1}:${v + 1}: no words of Tanzil's fall on it`);
      out.push(verse.join(" "));
    });
  });
  return out;
}
