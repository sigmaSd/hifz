// Finding a verse from what a speech model heard (src/recite.ts), on the real mushaf. What's "heard" is always
// taken from the mushaf's own text (cut, garbled by code), never typed.
import { expect, test } from "vite-plus/test";
import { normalizeArabic } from "../src/quran.ts";
import { Recitation, similarity } from "../src/recite.ts";
import { hafs, quran } from "./_quran.ts";

const recitation = new Recitation(quran);
const words = (i: number) => normalizeArabic(quran.data.simple[i]).split(" ").filter(Boolean);
/** The words of a verse and the ones after it, as recited on. */
const recited = (i: number, count: number) => {
  const out: string[] = [];
  for (let k = i; out.length < count && k < quran.verseCount; k++) out.push(...words(k));
  return out.slice(0, count);
};

/** Words heard one more at a time until a verse is the one: that verse and how many words it took. */
const listen = (heard: string[], r = recitation) => {
  for (let k = 1; k <= heard.length; k++) {
    const { one } = r.heard(heard.slice(0, k).join(" "));
    if (one) return { verse: one.index, after: k };
  }
  return null;
};

test("recite: a verse recited from its start is found, never another one, in a few words", () => {
  const counts: number[] = [];
  for (let i = 0; i < quran.verseCount; i += 97) {
    const found = listen(recited(i, 30));
    expect(found?.verse, quran.data.simple[i]).toBe(i);
    counts.push(found!.after);
  }
  counts.sort((a, b) => a - b);
  // half of them in 5 words or fewer
  expect(counts[Math.floor(counts.length / 2)]).toBeLessThanOrEqual(5);
}, 60_000); // a slow macOS runner took over 5 s: 65 verses, each listened to word by word

test("recite: words heard wrong (a letter missed or changed in one word of three) still find the verse", () => {
  const garble = (word: string, k: number) =>
    word.length < 3 ? word : k % 2 ? word.slice(0, 1) + word.slice(2) : word.slice(0, -1) + "ق";
  for (let i = 5; i < quran.verseCount; i += 211) {
    const heard = recited(i, 30).map((word, k) => (k % 3 === 1 ? garble(word, k) : word));
    expect(listen(heard)?.verse, quran.data.simple[i]).toBe(i);
  }
}, 60_000);

test("recite: the isti'adha and the basmala said first are set aside", () => {
  const i = quran.index(2, 2);
  const basmala = normalizeArabic(quran.data.basmala);
  const heard = recitation.heard(`أعوذ بالله من الشيطان الرجيم ${basmala} ${recited(i, 6).join(" ")}`);
  expect(heard.words).toEqual(recited(i, 6));
  expect(heard.one?.index).toBe(i);
});

test("recite: verses that begin alike stay candidates until a word tells them apart", () => {
  // two verses whose first five words are the same, and differ after
  const byOpening = new Map<string, number>();
  let pair: [number, number] | null = null;
  for (let i = 0; i < quran.verseCount && !pair; i++) {
    const w = words(i);
    if (w.length < 9) continue;
    const opening = w.slice(0, 5).join(" ");
    const other = byOpening.get(opening);
    if (other !== undefined && words(other)[5] !== w[5]) pair = [other, i];
    else byOpening.set(opening, i);
  }
  expect(pair).not.toBeNull();
  const [a, b] = pair!;
  const heard = recitation.heard(words(b).slice(0, 5).join(" "));
  expect(heard.one).toBeNull();
  expect(heard.candidates.map((c) => c.verse.index)).toEqual(expect.arrayContaining([a, b]));
  expect(listen(recited(b, 30))?.verse).toBe(b);
});

test("recite: a recitation started in the middle of a verse finds that verse", () => {
  for (const i of [quran.index(2, 255), quran.index(24, 35), quran.index(59, 22)]) {
    const w = words(i);
    const half = Math.floor(w.length / 2);
    expect(listen(w.slice(half).concat(recited(i + 1, 20)))?.verse).toBe(i);
  }
});

test("recite: works on the Hafs mushaf too; passages alike to a letter stay two candidates, the right one first", () => {
  const r = new Recitation(hafs);
  const of = (i: number) =>
    normalizeArabic(hafs.data.simple[i] ?? "")
      .split(" ")
      .filter(Boolean);
  for (let i = 30; i < hafs.verseCount; i += 401) {
    const heard = of(i).concat(of(i + 1));
    const found = listen(heard, r);
    if (found) expect(found.verse).toBe(i);
    // never one: another passage reads the same but for a letter (27:80-81 and 30:52-53)
    else expect(r.heard(heard.join(" ")).candidates[0].verse.index).toBe(i);
  }
});

test("recite: every verse that fits is counted, more than are listed (55:11, said again and again)", () => {
  const i = quran.index(55, 11);
  const same = quran.data.simple.filter((_, k) => words(k).join(" ") === words(i).join(" ")).length;
  const heard = recitation.heard(words(i).join(" "));
  expect(same).toBeGreaterThan(heard.candidates.length);
  expect(heard.fits).toBeGreaterThanOrEqual(same); // and those a word or two away
  expect(heard.one).toBeNull();
});

test("recite: nothing heard, nothing found", () => {
  expect(recitation.heard("")).toMatchObject({ candidates: [], one: null });
});

test("similarity: 1 for the same word, less for each letter off, 0 for words far apart", () => {
  expect(similarity("abcde", "abcde")).toBe(1);
  expect(similarity("abcde", "abcdf")).toBeCloseTo(0.8);
  expect(similarity("abcdefgh", "ab")).toBe(0);
});

test("excerpt: the verse as the mushaf writes it, cut around the words searched for", () => {
  const i = quran.index(2, 255);
  const written = quran.data.uthmani[i].split(" ");
  const w = words(i);
  if (written.length === w.length) {
    const middle = Math.floor(w.length / 2);
    const excerpt = quran.excerpt(i, w.slice(middle, middle + 2).join(" "));
    expect(excerpt.startsWith("… ")).toBe(true);
    expect(excerpt.endsWith(" …")).toBe(true);
    expect(excerpt).toContain(written.slice(middle, middle + 2).join(" "));
  }
  // a short verse whole, with nothing cut
  const short = quran.index(112, 1);
  expect(quran.excerpt(short)).toBe(quran.data.uthmani[short]);
});
