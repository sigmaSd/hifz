// The recitations: where a verse is in its sura's file, which verse is read at a moment, what's read next.
// The timings are a small made-up sura (the real ones are fetched and checked by tools/fetch-recitations.ts).

import { expect, test } from "vite-plus/test";
import {
  AUDIO_ORIGINS,
  audioUrl,
  nextVerse,
  RECITERS,
  verseAt,
  verseSpan,
  type Timings,
} from "../src/recitation.ts";

// sura 1 of a made-up recording: the basmala first (0–5 s), then three verses
const timings: Timings = {
  id: "test",
  riwaya: "qalun",
  read: 0,
  suras: [[5000, 9000, 9000, 15000, 15020, 21000]],
};

test("recitation: a verse's span in its file, and the verse read at a moment", () => {
  expect(verseSpan(timings, 1, 2)).toEqual({ start: 9, end: 15 });
  expect(verseAt(timings, 1, 2)).toBe(0); // the basmala: no verse yet
  expect(verseAt(timings, 1, 5)).toBe(1);
  expect(verseAt(timings, 1, 14.99)).toBe(2);
  expect(verseAt(timings, 1, 15.01)).toBe(3); // a 20 ms gap between verses counts as the next
  expect(verseAt(timings, 1, 99)).toBe(3);
});

test("recitation: on, again, or back to the page's start; the mushaf's end stops", () => {
  const page = { first: 10, last: 14 };
  expect(nextVerse(12, page, "off", 6214)).toBe(13);
  expect(nextVerse(14, page, "off", 6214)).toBe(15);
  expect(nextVerse(12, page, "verse", 6214)).toBe(12);
  expect(nextVerse(14, page, "page", 6214)).toBe(10);
  expect(nextVerse(12, page, "page", 6214)).toBe(13);
  expect(nextVerse(14, page, "sura", 6214)).toBe(10);
  expect(nextVerse(12, page, "sura", 6214)).toBe(13);
  expect(nextVerse(6213, page, "off", 6214)).toBeNull();
  // each verse three times: read once, twice, then on
  expect([1, 2, 3].map((read) => nextVerse(12, page, "verse3", 6214, read))).toEqual([12, 12, 13]);
});

test("recitation: sura files by number, and audio only from the reciters' CDN", () => {
  expect(audioUrl(RECITERS[0], 2)).toBe("https://cdn.mp3quran.net/audio/mahmoud-husary/r5/002.mp3");
  expect(AUDIO_ORIGINS).toEqual(["https://cdn.mp3quran.net"]);
});
