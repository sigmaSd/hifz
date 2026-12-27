// Recitations: who reads, where their audio is, and when each verse is read in it. Each recording is one
// audio file per sura (on mp3quran's CDN) with the start and end of every verse in it, in the mushaf's own
// numbering, the riwaya's (fetched and checked by tools/fetch-recitations.ts). Pure: the player (app/ui/player.ts) uses it,
// and the tests check it.

import type { Quran } from "./quran.ts";
import { ALL_RECITERS } from "./riwayat.ts";

export type Reciter = {
  /** Unique across riwayat: it names the timings' file and the folder of the suras kept on the device. */
  id: string;
  /** The riwaya it's in (src/riwayat.ts), whose numbering its timings follow. */
  riwaya: string;
  /** mp3quran's id for the timed recording. */
  read: number;
  name: { ar: string; en: string };
  /** The sura files: <folder>001.mp3 … 114.mp3. */
  folder: string;
};

/** Every recording, of every riwaya (src/riwayat.ts lists each one's). */
export const RECITERS: Reciter[] = ALL_RECITERS;

/** Where audio may come from: the page's CSP allows these, nothing else. */
export const AUDIO_ORIGINS = [...new Set(RECITERS.map((r) => new URL(r.folder).origin))];

/** A recording's timings: per sura, [start, end] of each verse in milliseconds from the file's start, flat. */
export type Timings = { id: string; riwaya: string; read: number; suras: number[][] };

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

/** What the player does when a verse ends: go on, read it again (without end, or until it was read three
 *  times), or go on to the end of the page or the sura and start that again. */
export type Repeat = "off" | "verse" | "verse3" | "page" | "sura";

/** Where the recitation stops by itself: nowhere, at the end of the page, sura or juz' it's in, after a verse
 *  picked, or after that many minutes of listening (at the end of the verse being read then). */
export type Stop = "never" | "page" | "sura" | "juz" | "verse" | "15" | "30" | "60";

/** The last verse to read (by index in the mushaf) when reading from `from`: Infinity when no place stops it
 *  (never, minutes; and a verse picked, which the player knows). */
export function lastVerse(quran: Quran, stop: Stop, from: number): number {
  const { sura, aya } = quran.ref(from);
  if (stop === "page") return quran.page(quran.pageOf(sura, aya)).at(-1)!.index;
  if (stop === "sura") return quran.index(sura, quran.data.suras[sura - 1].ayas);
  if (stop !== "juz") return Infinity;
  const next = quran.data.juz.map(([s, a]) => quran.index(s, a)).find((start) => start > from);
  return (next ?? quran.verseCount) - 1;
}

/**
 * The verse to read after one ends (by index in the mushaf), or null to stop: the next one, the same one
 * (repeat verse; each verse three times, while it was read fewer: `read`), or back to the first of the range
 * (repeat page, repeat sura) when it was the last. After `last` it stops, whatever is repeated.
 */
export function nextVerse(
  current: number,
  range: { first: number; last: number },
  repeat: Repeat,
  total: number,
  read = 1,
  last = Infinity,
) {
  if (repeat === "verse3" && read < 3) return current;
  if (current >= last) return null;
  if (repeat === "verse") return current;
  if ((repeat === "page" || repeat === "sura") && current >= range.last) return range.first;
  return current + 1 < total ? current + 1 : null;
}
