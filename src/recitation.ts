// Recitations: who reads, where their audio is, and when each verse is read in it. Each recording is one
// audio file per sura (on mp3quran's CDN) with the start and end of every verse in it, in the mushaf's own
// numbering (fetched and checked by tools/fetch-recitations.ts). Pure: the player (app/ui/player.ts) uses it,
// and the tests check it.

export type Reciter = {
  id: string;
  /** mp3quran's id for the timed recording. */
  read: number;
  name: { ar: string; en: string };
  /** The sura files: <folder>001.mp3 … 114.mp3. */
  folder: string;
};

/** The Qalun 'an Nafi' recordings with verse timings, the first the default (the slowest: for memorizing). */
export const RECITERS: Reciter[] = [
  {
    id: "husary",
    read: 270,
    name: { ar: "محمود خليل الحصري", en: "Mahmoud Khalil al-Husary" },
    folder: "https://cdn.mp3quran.net/audio/mahmoud-husary/r5/",
  },
  {
    id: "hudhaifi",
    read: 75,
    name: { ar: "علي الحذيفي", en: "Ali al-Hudhaifi" },
    folder: "https://cdn.mp3quran.net/audio/ali-hudhaifi/r2/",
  },
  {
    id: "dokali",
    read: 208,
    name: { ar: "الدوكالي محمد العالم", en: "ad-Dokali Muhammad al-Alim" },
    folder: "https://cdn.mp3quran.net/audio/dokali-alim/r1/",
  },
];

/** Where audio may come from: the page's CSP allows these, nothing else. */
export const AUDIO_ORIGINS = [...new Set(RECITERS.map((r) => new URL(r.folder).origin))];

/** A recording's timings: per sura, [start, end] of each verse in milliseconds from the file's start, flat. */
export type Timings = { id: string; read: number; suras: number[][] };

export const audioUrl = (reciter: Reciter, sura: number) =>
  `${reciter.folder}${String(sura).padStart(3, "0")}.mp3`;

/** When a verse is read, in seconds into its sura's file. */
export function verseSpan(timings: Timings, sura: number, aya: number): { start: number; end: number } {
  const flat = timings.suras[sura - 1];
  return { start: flat[(aya - 1) * 2] / 1000, end: flat[(aya - 1) * 2 + 1] / 1000 };
}

/** The verse being read at a moment of a sura's file (the last one started by then), or 0 before the first. */
export function verseAt(timings: Timings, sura: number, seconds: number): number {
  const flat = timings.suras[sura - 1];
  const ms = seconds * 1000;
  let aya = 0;
  for (let k = 0; k * 2 < flat.length; k++) {
    if (flat[k * 2] <= ms + 20) aya = k + 1;
    else break;
  }
  return aya;
}

/** What the player does when a verse ends: go on, read it again, or start the page (or range) again. */
export type Repeat = "off" | "verse" | "page";

/**
 * The verse to read after one ends (by index in the mushaf), or null to stop: the next one, the same one
 * (repeat verse), or back to the first of the range (repeat page) when it was the last.
 */
export function nextVerse(
  current: number,
  range: { first: number; last: number },
  repeat: Repeat,
  total: number,
) {
  if (repeat === "verse") return current;
  if (repeat === "page" && current >= range.last) return range.first;
  return current + 1 < total ? current + 1 : null;
}
