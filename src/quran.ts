// The Quran as the app knows it: the verified text of one riwaya (src/riwayat.ts; loaded from its
// quran/<riwaya>.json, built by tools/build-data.ts from the King Fahd Complex's data) and everything computed
// from it — references, pages, search, similar verses. Verse numbers and indexes are that riwaya's own.
// Pure and synchronous, so the page and the tests use the same code; the companion's tools (src/companion.ts)
// answer from here, never from the model's memory.

/** What quran/<riwaya>.json holds. Verses are numbered from 0 in mushaf order ("index"). */
export interface QuranData {
  source: string;
  /** Whose reading this text is: its id in src/riwayat.ts ("qalun", "hafs"). */
  riwaya: string;
  /** The basmala as this mushaf writes it, shown above every sura but At-Tawba (and a sura it's a verse of). */
  basmala: string;
  suras: { start: number; ayas: number; name: string; tname: string; ename: string; type: string }[];
  /** First verse of each of the 604 pages of the mushaf, as [sura, aya]. */
  pages: [number, number][];
  /** First verse of each of the 30 juz', as [sura, aya]. */
  juz: [number, number][];
  /** Each page's lines as printed, top to bottom (15; 8 on the first two). */
  lines: PageLine[][];
  /** The verses in Uthmani script, with all their marks: what is shown and quoted. */
  uthmani: string[];
  /** The same verses as letters only (normalizeArabic): what search and comparison work on. */
  simple: string[];
}

/**
 * A printed line: a sura's heading, the basmala, or a line of verses, given by where it starts ([verse index,
 * word]: words are a verse's text split at its spaces); it runs to where the next line of verses starts.
 */
export type PageLine = { sura: number } | "basmala" | [number, number];

/** A printed line as the reader draws it: a line of verses is the words `from`–`to` (not included) of each. */
export type Line =
  | { sura: number }
  | { basmala: true }
  | { verses: { index: number; from: number; to: number; last: boolean }[] };

export interface Ref {
  sura: number;
  aya: number;
}

export interface Verse extends Ref {
  index: number;
  page: number;
  /** The verse exactly as in the verified text. */
  text: string;
}

/** Arabic letters reduced to their skeleton, so "إِنَّ" finds "ان" and أ/إ/آ/ٱ are one letter. */
export function normalizeArabic(s: string): string {
  return (
    s
      .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g, "")
      // the letters with a vowel attached (Unicode's Arabic Extended-B, the Complex's Qalun text since 3.0): the
      // alefs an alef, the tatweels and dots marks
      .replace(/[\u0870-\u0882]/g, "ا")
      // oxlint-disable-next-line no-misleading-character-class -- each mark is taken off on its own, on purpose
      .replace(/[\u0883-\u0885\u0887\u0888\u0898-\u089F\u08C9-\u08E1\u08E3-\u08FF]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/ة/g, "ه")
      // the dotless final ya of Maghribi spelling (ے), the ya with three dots below (ۑ) and the thin ya are a
      // ya; right-to-left marks are invisible
      .replace(/[\u06D2\u06D1\u0886]/g, "\u064A")
      .replace(/\u200F/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Western digits as Arabic-Indic ones (verse markers). */
export const arabicDigits = (n: number) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

export class Quran {
  readonly data: QuranData;
  #pageOf: Int16Array;
  #words: string[][] | null = null;
  #bigrams: Map<string, number[]> | null = null;

  constructor(data: QuranData) {
    this.data = data;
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

  /** Page n's lines as printed (1–604). */
  lines(n: number): Line[] {
    const all = this.data.lines;
    return all[n - 1].map((line, k): Line => {
      if (line === "basmala") return { basmala: true };
      if (!Array.isArray(line)) return line;
      // where the next line of verses starts, on this page or a later one; the text's end after the last
      let next: [number, number] = [this.verseCount, 0];
      search: for (let p = n - 1, j = k + 1; p < all.length; p++, j = 0)
        for (; j < all[p].length; j++) {
          const l = all[p][j];
          if (Array.isArray(l)) {
            next = l;
            break search;
          }
        }
      const verses = [];
      for (let i = line[0]; i <= Math.min(next[0], this.verseCount - 1); i++) {
        const length = this.#wordCount(i);
        const from = i === line[0] ? line[1] : 0;
        const to = i === next[0] ? next[1] : length;
        if (to > from) verses.push({ index: i, from, to, last: to === length });
      }
      return { verses };
    });
  }

  /** The verses with words on page n: those starting there, and one running over from the page before. */
  shownOn(n: number): number[] {
    const out = new Set<number>();
    for (const line of this.lines(n)) if ("verses" in line) for (const v of line.verses) out.add(v.index);
    return [...out];
  }

  #counts: number[] = [];
  #wordCount(i: number): number {
    return (this.#counts[i] ??= this.data.uthmani[i].split(" ").length);
  }

  /** The juz' (1–30) a mushaf page (1–604) begins in. */
  juzOf(page: number): number {
    const first = this.page(page)[0].index;
    let juz = 1;
    for (let k = 1; k < this.data.juz.length; k++) if (this.index(...this.data.juz[k]) <= first) juz = k + 1;
    return juz;
  }

  /** Verses sura:from–to (clamped to the sura). */
  range(sura: number, from: number, to = from): Verse[] {
    const last = Math.min(to, this.data.suras[sura - 1]?.ayas ?? 0);
    const out: Verse[] = [];
    for (let a = Math.max(1, from); a <= last; a++) out.push(this.verse(this.index(sura, a)));
    return out;
  }

  /**
   * The verse's text for display, and whether the basmala goes above it: each sura's start that's printed
   * under one, all but At-Tawba's (and Al-Fatiha's in a count where its basmala is its first verse).
   */
  display(v: Verse): { basmala: boolean; text: string } {
    return { basmala: v.aya === 1 && this.#basmalaAbove().has(v.sura), text: v.text };
  }

  #underBasmala: Set<number> | null = null;
  #basmalaAbove(): Set<number> {
    if (this.#underBasmala) return this.#underBasmala;
    const out = new Set<number>();
    const all = this.data.lines.flat();
    all.forEach((line, k) => {
      if (typeof line === "object" && !Array.isArray(line) && all[k + 1] === "basmala") out.add(line.sura);
    });
    return (this.#underBasmala = out);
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
   * The verse as the mushaf writes it, cut to a few words around where `query` (normalized, as search takes it)
   * is found in it, "…" where it's cut; the verse's first words when the query isn't in it.
   */
  excerpt(index: number, query = "", around = 4): string {
    const written = this.data.uthmani[index].split(" ");
    const q = normalizeArabic(query);
    const count = q ? q.split(" ").length : 0;
    let first = -1;
    if (q) {
      const words = this.#wordsOf(index);
      const at = words.join(" ").indexOf(q);
      if (at >= 0 && written.length === words.length)
        first = words.join(" ").slice(0, at).split(" ").length - 1;
      else {
        // the two texts split differently here: the written word the query's first word is part of
        const start = q.split(" ")[0];
        first = written.findIndex((word) => {
          const plain = normalizeArabic(word);
          return plain !== "" && (plain.includes(start) || start.includes(plain));
        });
      }
    }
    const from = first < 0 ? 0 : Math.max(0, first - around);
    const to = Math.min(written.length, first < 0 ? around * 2 + 2 : first + count + around);
    return `${from > 0 ? "… " : ""}${written.slice(from, to).join(" ")}${to < written.length ? " …" : ""}`;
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
