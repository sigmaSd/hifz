// The Quran as the app knows it: the verified Tanzil text (loaded from quran.json, built by
// tools/build-data.ts) and everything computed from it — references, pages, search, similar verses.
// Pure and synchronous, so the page and the tests use the same code; the companion's tools (src/companion.ts)
// answer from here, never from the model's memory.

/** What quran.json holds. Verses are numbered 0–6235 in mushaf order ("index"). */
export interface QuranData {
  source: string;
  suras: { start: number; ayas: number; name: string; tname: string; ename: string; type: string }[];
  /** First verse of each of the 604 pages (Madani mushaf), as [sura, aya]. */
  pages: [number, number][];
  /** First verse of each of the 30 juz', as [sura, aya]. */
  juz: [number, number][];
  /** Uthmani script, with full diacritics: what is shown and quoted. */
  uthmani: string[];
  /** The same verses without diacritics: what search and comparison work on. */
  simple: string[];
}

export interface Ref {
  sura: number;
  aya: number;
}

export interface Verse extends Ref {
  index: number;
  page: number;
  /** The verse exactly as in the Tanzil Uthmani text. */
  text: string;
}

/** Arabic letters reduced to their skeleton, so "إِنَّ" finds "ان" and أ/إ/آ/ٱ are one letter. */
export function normalizeArabic(s: string): string {
  return s
    .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

/** Western digits as Arabic-Indic ones (verse markers). */
export const arabicDigits = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

export class Quran {
  readonly data: QuranData;
  #pageOf: Int16Array;
  /** The basmala's four words, normalized: Tanzil writes them before the first verse of every sura but 1 and 9
   * (in 95 and 97 with a shadda on the first letter, joined to the previous sura's recitation). */
  #basmala: string;
  #words: string[][] | null = null;
  #bigrams: Map<string, number[]> | null = null;

  constructor(data: QuranData) {
    this.data = data;
    this.#basmala = normalizeArabic(data.uthmani[0]);
    this.#pageOf = new Int16Array(data.uthmani.length);
    const starts = data.pages.map(([s, a]) => this.index(s, a));
    let page = 0;
    for (let i = 0; i < data.uthmani.length; i++) {
      while (page + 1 < starts.length && starts[page + 1] <= i) page++;
      this.#pageOf[i] = page + 1;
    }
  }

  get verseCount() {
    return this.data.uthmani.length;
  }

  /** Whether sura:aya exists. */
  valid(sura: number, aya: number): boolean {
    return (
      Number.isInteger(sura) &&
      Number.isInteger(aya) &&
      sura >= 1 &&
      sura <= 114 &&
      aya >= 1 &&
      aya <= this.data.suras[sura - 1].ayas
    );
  }

  index(sura: number, aya: number): number {
    if (!this.valid(sura, aya)) throw new RangeError(`No verse ${sura}:${aya}`);
    return this.data.suras[sura - 1].start + aya - 1;
  }

  ref(index: number): Ref {
    let lo = 0;
    let hi = 113;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.data.suras[mid].start <= index) lo = mid;
      else hi = mid - 1;
    }
    return { sura: lo + 1, aya: index - this.data.suras[lo].start + 1 };
  }

  verse(index: number): Verse {
    return { ...this.ref(index), index, page: this.#pageOf[index], text: this.data.uthmani[index] };
  }

  pageOf(sura: number, aya: number): number {
    return this.#pageOf[this.index(sura, aya)];
  }

  /** The verses printed on a mushaf page (1–604). */
  page(n: number): Verse[] {
    const [s, a] = this.data.pages[n - 1];
    const start = this.index(s, a);
    const end = n < this.data.pages.length ? this.index(...this.data.pages[n]) : this.verseCount;
    return Array.from({ length: end - start }, (_, k) => this.verse(start + k));
  }

  /** Verses sura:from–to (clamped to the sura). */
  range(sura: number, from: number, to = from): Verse[] {
    const last = Math.min(to, this.data.suras[sura - 1]?.ayas ?? 0);
    const out: Verse[] = [];
    for (let a = Math.max(1, from); a <= last; a++) out.push(this.verse(this.index(sura, a)));
    return out;
  }

  /** The verse's text for display: the basmala Tanzil prefixes to a sura's first verse is shown apart. */
  display(v: Verse): { basmala: boolean; text: string } {
    if (v.aya === 1 && v.sura !== 1 && v.sura !== 9) {
      const words = v.text.split(" ");
      if (normalizeArabic(words.slice(0, 4).join(" ")) === this.#basmala)
        return { basmala: true, text: words.slice(4).join(" ") };
    }
    return { basmala: false, text: v.text };
  }

  /** Verses whose letters contain the query (diacritics, hamza shapes and spacing ignored), in mushaf order. */
  search(query: string, limit = 20): { total: number; verses: Verse[] } {
    const q = normalizeArabic(query);
    if (!q) return { total: 0, verses: [] };
    const hits: number[] = [];
    for (let i = 0; i < this.verseCount; i++) if (this.#norm(i).includes(q)) hits.push(i);
    return { total: hits.length, verses: hits.slice(0, limit).map((i) => this.verse(i)) };
  }

  /**
   * Verses that share wording with this one (mutashabihat candidates): ranked by the word pairs they share,
   * with the longest run of words they have in common. Verses next to it in the same sura are left out.
   */
  similar(sura: number, aya: number, limit = 8): { verse: Verse; score: number; shared: string }[] {
    const i = this.index(sura, aya);
    const words = this.#wordsOf(i);
    const mine = new Set(pairs(words));
    if (mine.size === 0) return [];
    const counts = new Map<number, number>();
    for (const p of mine)
      for (const j of this.#index().get(p) ?? []) if (j !== i) counts.set(j, (counts.get(j) ?? 0) + 1);
    const out: { verse: Verse; score: number; shared: string }[] = [];
    for (const [j, n] of counts) {
      const theirs = new Set(pairs(this.#wordsOf(j)));
      const score = (2 * n) / (mine.size + theirs.size);
      const run = longestRun(words, this.#wordsOf(j));
      if (run.length < 3 && score < 0.5) continue; // two common words say nothing
      const other = this.ref(j);
      if (other.sura === sura && Math.abs(other.aya - aya) <= 1) continue;
      out.push({
        verse: this.verse(j),
        score: Math.round(score * 100) / 100,
        shared: this.#asWritten(j, run),
      });
    }
    return out
      .sort(
        (a, b) => b.shared.split(" ").length * 0.1 + b.score - (a.shared.split(" ").length * 0.1 + a.score),
      )
      .slice(0, limit);
  }

  /**
   * A run of a verse's normalized words as the mushaf writes them (Uthmani, with its marks). The two texts
   * nearly always split into the same words; where they don't (one Uthmani word is two plain ones), the run
   * is matched from the verse's end instead. An alignment counts when most of its words agree once
   * normalized (the spellings differ: Uthmani ٱلصَّلَوٰةَ, plain الصلاة); else the normalized words.
   */
  #asWritten(i: number, run: string[]): string {
    const words = this.#wordsOf(i);
    const written = this.data.uthmani[i].split(" ");
    let k = 0;
    while (k + run.length <= words.length && !run.every((word, n) => words[k + n] === word)) k++;
    if (k + run.length > words.length) return run.join(" ");
    for (const shift of new Set([0, written.length - words.length])) {
      const slice = written.slice(k + shift, k + shift + run.length);
      if (k + shift < 0 || slice.length !== run.length) continue;
      const agree = slice.filter((word, n) => normalizeArabic(word) === run[n]).length;
      if (agree >= Math.ceil(run.length * 0.6)) return slice.join(" ");
    }
    return run.join(" ");
  }

  #normCache: string[] = [];
  #norm(i: number): string {
    return (this.#normCache[i] ??= normalizeArabic(this.data.simple[i]));
  }

  #wordsOf(i: number): string[] {
    this.#words ??= this.data.simple.map((_, k) => this.#norm(k).split(" ").filter(Boolean));
    return this.#words[i];
  }

  #index(): Map<string, number[]> {
    if (this.#bigrams) return this.#bigrams;
    const m = new Map<string, number[]>();
    for (let i = 0; i < this.verseCount; i++)
      for (const p of new Set(pairs(this.#wordsOf(i)))) {
        const list = m.get(p);
        if (list) list.push(i);
        else m.set(p, [i]);
      }
    return (this.#bigrams = m);
  }
}

function pairs(words: string[]): string[] {
  const out: string[] = [];
  for (let k = 0; k + 1 < words.length; k++) out.push(`${words[k]} ${words[k + 1]}`);
  return out;
}

/** The longest sequence of consecutive words found in both. */
function longestRun(a: string[], b: string[]): string[] {
  let best = [0, 0];
  const prev = Array.from({ length: b.length + 1 }, () => 0);
  for (let x = 1; x <= a.length; x++) {
    let diag = 0;
    for (let y = 1; y <= b.length; y++) {
      const keep = prev[y];
      prev[y] = a[x - 1] === b[y - 1] ? diag + 1 : 0;
      if (prev[y] > best[0]) best = [prev[y], x];
      diag = keep;
    }
  }
  return a.slice(best[1] - best[0], best[1]);
}

/** "2:255", "2:255-257", "٢:٢٥٥" → a sura and a verse range, or null. */
export function parseRef(s: string): { sura: number; from: number; to: number } | null {
  const w = s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const m = w.match(/^\s*(\d{1,3})\s*[:：]\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\s*$/);
  if (!m) return null;
  const from = Number(m[2]);
  return { sura: Number(m[1]), from, to: m[3] ? Number(m[3]) : from };
}
