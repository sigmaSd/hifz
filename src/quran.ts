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
  /** The same verses' words as they're spelled today (Tanzil's Hafs text: src/today.ts), for search alone. */
  today: string[];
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

// Search by everyday spelling. The mushaf writes many words otherwise than people type them today: an alef as a
// small one over the line, or over a waw or a ya that isn't said; a small waw or ya; a hamza without its seat, or
// on another; one lam for two; "ya" joined to the word called; an open ta. So verses are searched with what
// normalizeArabic drops kept (spelled), and what's typed becomes a pattern (typedPattern): each letter, any of
// the ways the mushaf writes it. A verse is searched in today's spelling too (QuranData.today): what follows no
// rule is found there, and what a riwaya reads otherwise than Hafs, here. Measured: tests/search.test.ts.

/** Words as letters, for typedPattern: their small letters (alef, waw, ya, nun) and the hamza's shapes kept, a
 *  hamza without a seat as ء, a waw said as an alef as ۄ, a ya said as one as ى. */
const spelled = (text: string) =>
  text
    .replace(/[\u064A\u06D2]\u0640?[\u0654\u0655]/g, "ئ")
    .replace(/\u0648[\u0654\u0655]/g, "ؤ")
    .replace(/[\u0654\u0655]/g, "ء")
    .replace(/[\u0649\u064A]\u0670/g, "ى")
    .replace(/\u0648\u0670/g, "ۄ")
    .replace(/[\u0870-\u0882ٱ]/g, "ا")
    .replace(/[\u06D2\u06D1\u0886]/g, "ي")
    .replace(/إ/g, "أ")
    // oxlint-disable-next-line no-misleading-character-class -- each small letter is kept on its own, on purpose
    .replace(/[^ \u0621-\u063A\u0641-\u064A\u06C4\u0670\u06E5-\u06E8]/g, "")
    .replace(/ +/g, " ")
    .trim();

/** Each letter typed, as the mushaf may write it; one not here is itself. */
const WRITTEN: Record<string, string> = {
  ا: "(?:[ءۄ]ا|[اأءىۄ\u0670])",
  "\u0670": "(?:[ءۄ]ا|[اأءىۄ\u0670])",
  آ: "(?:[ءأ]ا|[اأء])",
  أ: "(?:ءا|[أاء])",
  ء: "[ءأؤئ]",
  ؤ: "[ؤءأئو]",
  ئ: "(?:[ئءأ]ي|[ئءأؤي])",
  و: "[وؤۄ\u06E5]",
  ۄ: "[ۄوا]",
  ي: "[يئى\u06E6\u06E7]",
  ى: "[ىيا\u0670\u06E6\u06E7]",
  ن: "[ن\u06E8]",
  ه: "[هة]",
  ة: "[ةهت]",
  " ": " ?", // "يا أيها" is one word there
};

/** What was typed, as a pattern to look for in verses as `spelled` writes them; null without a letter. */
export function typedPattern(typed: string): RegExp | null {
  const letters = spelled(typed);
  let pattern = "";
  for (let k = 0; k < letters.length; k++) {
    const letter = letters[k];
    const [before, last, next] = [letters[k - 2], letters[k - 1], letters[k + 1] ?? " "];
    let written = WRITTEN[letter] ?? letter;
    if (/[\u06E5-\u06E8]/.test(letter)) continue; // skipped below, wherever they are
    // a hamza inside a word may have any seat
    if (letter === "أ" && last && last !== " ") written = "(?:ءا|[أاءؤئ\u0670])";
    // "النبيين", "النبيون", "النبوة": with a hamza in Qalun's reading
    else if (letter === "ي" && last === "ي") written = `(?:ء?${written})?`;
    else if ((letter === "و" && last === "ي") || (letter === "ة" && last === "و")) written = `ء?${written}`;
    // "جاء أحد": he reads one hamza of the two
    else if (letter === "ء" && last === "ا" && letters[k + 1] === " ") written += "?";
    // "إلى", "على": never with an alef
    else if (letter === "ى" && last === "ل") written = "[ىي\u0670\u06E6\u06E7]";
    // one lam for two ("الليل"), but never in the name of Allah
    else if (letter === "ل" && last === "ل" && before === "ا" && next !== "ه") written = "ل?";
    // alefs left out: "جاءوا", "فاسأل"
    else if (letter === "ا" && last === "و" && before === "ء" && next === " ") written += "?";
    else if (letter === "ا" && /[وف]/.test(last ?? "") && next === "س") written += "?";
    pattern += `${written}[\u0670\u06E5-\u06E8]*`;
  }
  return pattern ? new RegExp(pattern) : null;
}

/** Whether a sura's name is what was typed, or has it in it: "الرحمان" is الرحمن too. `close`: or is a typing
 *  mistake away from it. */
export function nameMatches(name: string, typed: string, close = false): boolean {
  const [n, q] = [normalizeArabic(name), normalizeArabic(typed)];
  if (!q) return false;
  if (close) return isClose(q, n);
  const bare = (s: string) => s.replace(/[اء]/g, "");
  return n.includes(q) || (bare(q).length >= 3 && bare(n).includes(bare(q)));
}

/** A word without the "and", "by", "the"… written joined to it: its first letter is no more certain than others. */
const stem = (word: string) => word.replace(/^[وف]?(?:[بك]?ال|لل)(?=..)/, "");

/** How many mistakes a word of this many letters may have and still be recognized. */
const mistakes = (length: number) => (length < 4 ? 0 : length < 8 ? 1 : 2);

/** How many letters to change, add, leave out or swap to make one word the other; more than `most`: Infinity. */
function mistakesBetween(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return Infinity;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let x = 1; x <= a.length; x++) {
    const row = [x];
    for (let y = 1; y <= b.length; y++) {
      row[y] = Math.min(last[y] + 1, row[y - 1] + 1, last[y - 1] + (a[x - 1] === b[y - 1] ? 0 : 1));
      if (x > 1 && y > 1 && a[x - 1] === b[y - 2] && a[x - 2] === b[y - 1])
        row[y] = Math.min(row[y], before[y - 2] + 1);
    }
    if (Math.min(...row) > most) return Infinity;
    [before, last] = [last, row];
  }
  return last[b.length] <= most ? last[b.length] : Infinity;
}

/** How far a word typed is from a word (both normalized), Infinity when it isn't that word mistyped. */
const mistyped = (typed: string, word: string) =>
  typed === word ? 0 : mistakesBetween(stem(typed), stem(word), mistakes(stem(typed).length));
const isClose = (typed: string, word: string) => mistyped(typed, word) < Infinity;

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

  /** The verses that run over the end of a page, and the piece of their text (split at the spaces) each page after
   *  the first starts with. */
  #over: Map<number, number[]> | null = null;
  #runsOver(index: number): number[] {
    if (!this.#over) {
      this.#over = new Map();
      for (const lines of this.data.lines) {
        const first = lines.find((line): line is [number, number] => Array.isArray(line));
        if (first && first[1] > 0) this.#over.set(first[0], [...(this.#over.get(first[0]) ?? []), first[1]]);
      }
    }
    return this.#over.get(index) ?? [];
  }

  /** The page a piece of a verse's text (split at the spaces, from 0) is printed on: a verse may run over its page's
   *  end. */
  pageAt(index: number, piece: number): number {
    return this.#pageOf[index] + this.#runsOver(index).filter((from) => piece >= from).length;
  }

  /** The pieces of a verse printed on a page: from one to before another, of how many. */
  partOn(page: number, index: number): { from: number; to: number; of: number } {
    const of = this.#wordCount(index);
    const starts = [0, ...this.#runsOver(index), of];
    const k = Math.max(0, Math.min(starts.length - 2, page - this.#pageOf[index]));
    return { from: starts[k], to: starts[k + 1], of };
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

  /**
   * Verses with these words, in mushaf order, typed as the mushaf writes them or as they're spelled today
   * (diacritics, hamza shapes and spacing ignored). When no verse has them, the verses with the closest words
   * (`close`): typed with a mistake, or with a space missing; not looked for, being slower, with `exact`.
   */
  search(query: string, limit = 20, exact = false): { total: number; close: boolean; verses: Verse[] } {
    const pattern = typedPattern(query);
    const letters = normalizeArabic(query);
    if (!pattern) return { total: 0, close: false, verses: [] };
    let hits: number[] = [];
    for (let i = 0; i < this.verseCount; i++)
      if (pattern.test(this.#spelled(i).text) || this.#today(i).includes(letters)) hits.push(i);
    const close = hits.length === 0 && !exact;
    if (close) hits = this.#closest(letters);
    return {
      total: hits.length,
      close: close && hits.length > 0,
      verses: hits.slice(0, limit).map((i) => this.verse(i)),
    };
  }

  /** The verses whose words are the fewest mistakes away from these (normalized), in mushaf order. */
  #closest(letters: string): number[] {
    // a space missing, or one too many
    const joined = letters.replace(/ /g, "");
    if (joined.length < 4) return [];
    const hits: number[] = [];
    for (let i = 0; i < this.verseCount; i++)
      if (this.#today(i).replace(/ /g, "").includes(joined)) hits.push(i);
    if (hits.length) return hits;
    // the words typed lately are looked for again as the search is corrected; older ones aren't
    if (this.#far.size > 40) this.#far.clear();
    let fewest = Infinity;
    for (let i = 0; i < this.verseCount; i++) {
      const run = this.#mistypedIn(i, letters.split(" "));
      if (!run || run.mistakes > fewest) continue;
      if (run.mistakes < fewest) hits.length = 0;
      fewest = run.mistakes;
      hits.push(i);
    }
    return hits;
  }

  /** Where a verse has these words one after another, each perhaps mistyped: the closest place. */
  #mistypedIn(i: number, typed: string[]): { at: number; mistakes: number } | null {
    const words = this.#today(i).split(" ");
    const far = typed.map((word) => {
      let known = this.#far.get(word);
      if (!known) this.#far.set(word, (known = new Map()));
      return known;
    });
    let best: { at: number; mistakes: number } | null = null;
    for (let at = 0; at + typed.length <= words.length; at++) {
      let sum = 0;
      for (let k = 0; k < typed.length && sum < Infinity; k++) {
        const word = words[at + k];
        let d = far[k].get(word);
        if (d === undefined) far[k].set(word, (d = mistyped(typed[k], word)));
        sum += d;
      }
      if (sum < (best?.mistakes ?? Infinity)) best = { at, mistakes: sum };
    }
    return best;
  }
  /** Each word typed → how far the mushaf's words are from it. */
  #far = new Map<string, Map<string, number>>();

  /**
   * The verse as the mushaf writes it, cut to a few words around where `query` (as search takes it) is found in
   * it, "…" where it's cut; the verse's first words when the query isn't in it.
   */
  excerpt(index: number, query = "", around = 4): string {
    const written = this.data.uthmani[index].split(" ");
    const [first, last] = this.#place(index, query) ?? [-1, -1];
    const from = first < 0 ? 0 : Math.max(0, first - around);
    const to = Math.min(written.length, first < 0 ? around * 2 + 2 : last + 1 + around);
    return `${from > 0 ? "… " : ""}${written.slice(from, to).join(" ")}${to < written.length ? " …" : ""}`;
  }

  /** The first and last written word of what search found of `query` in a verse. */
  #place(index: number, query: string): [number, number] | null {
    const { text, words } = this.#spelled(index);
    const wordAt = (inText: string, at: number) => inText.slice(0, at).split(" ").length - 1;
    const found = typedPattern(query)?.exec(text);
    if (found)
      return [words[wordAt(text, found.index)], words[wordAt(text, found.index + found[0].trimEnd().length)]];
    const letters = normalizeArabic(query);
    if (!letters) return null;
    // found in today's spelling only: about the same place among the written words, which differ by few
    const today = this.#today(index);
    const count = letters.split(" ").length;
    const at = today.includes(letters)
      ? wordAt(today, today.indexOf(letters))
      : this.#mistypedIn(index, letters.split(" "))?.at;
    if (at === undefined) return null;
    const near = (k: number) =>
      words[Math.min(words.length - 1, Math.round((k * words.length) / today.split(" ").length))];
    return [near(at), near(at + count - 1)];
  }

  /** What the first search would make of every verse, made ahead, a few verses at each step. */
  *readySearch(): Generator<void, void> {
    for (let i = 0; i < this.verseCount; i++) {
      this.#spelled(i);
      this.#today(i);
      if (i % 20 === 19) yield;
    }
  }

  /** The same for similar(). */
  *readySimilar(): Generator<void, void> {
    for (let i = 0; i < this.verseCount; i++) {
      this.#norm(i);
      if (i % 20 === 19) yield;
    }
    yield* this.#makeIndex();
  }

  #todayCache: string[] = [];
  /** A verse in today's spelling, normalized. */
  #today(i: number): string {
    return (this.#todayCache[i] ??= normalizeArabic(this.data.today[i]));
  }

  #spelledCache: { text: string; words: number[] }[] = [];
  /** A verse for typedPattern: its words `spelled`, and which written word each is (a sign alone is none). */
  #spelled(i: number): { text: string; words: number[] } {
    const kept = this.#spelledCache[i];
    if (kept) return kept;
    const words: number[] = [];
    const text: string[] = [];
    this.data.uthmani[i].split(" ").forEach((word, k) => {
      const letters = spelled(word);
      if (!letters) return;
      text.push(letters);
      words.push(k);
    });
    return (this.#spelledCache[i] = { text: text.join(" "), words });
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
    if (!this.#bigrams) for (const _ of this.#makeIndex()); // all at once
    return this.#bigrams!;
  }

  *#makeIndex(): Generator<void, void> {
    const m = new Map<string, number[]>();
    for (let i = 0; i < this.verseCount && !this.#bigrams; i++) {
      for (const p of new Set(pairs(this.#wordsOf(i)))) {
        const list = m.get(p);
        if (list) list.push(i);
        else m.set(p, [i]);
      }
      if (i % 20 === 19) yield;
    }
    this.#bigrams ??= m;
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
