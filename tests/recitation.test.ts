// The recitations: where a verse is in its sura's file, which verse is read at a moment, what's read next.
// The timings are a small made-up sura (the real ones, carried by the apps, are fetched and checked by
// tools/fetch-recitations.ts).

import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";
import {
  AUDIO_ORIGINS,
  audioUrl,
  lastVerse,
  nextVerse,
  RECITERS,
  verseAt,
  verseSpan,
  type Stop,
  type Timings,
} from "../src/recitation.ts";
import { quran } from "./_quran.ts";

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

test("recitation: after the last verse it stops, whatever is repeated", () => {
  const page = { first: 10, last: 14 };
  expect(nextVerse(12, page, "off", 6214, 1, 12)).toBeNull();
  expect(nextVerse(11, page, "off", 6214, 1, 12)).toBe(12);
  expect(nextVerse(12, page, "verse", 6214, 9, 12)).toBeNull();
  expect(nextVerse(14, page, "page", 6214, 1, 14)).toBeNull();
  // the last verse is read its three times first
  expect([1, 2, 3].map((read) => nextVerse(12, page, "verse3", 6214, read, 12))).toEqual([12, 12, null]);
});

test("recitation: the last verse of the page, the sura or the juz' it's read from", () => {
  const from = quran.index(2, 1);
  const ref = (stop: Stop, index = from) => {
    const { sura, aya } = quran.ref(lastVerse(quran, stop, index));
    return [sura, aya];
  };
  const page = quran.page(quran.pageOf(2, 1)).at(-1)!;
  expect(ref("page")).toEqual([page.sura, page.aya]);
  expect(ref("sura")).toEqual([2, quran.data.suras[1].ayas]);
  const [sura, aya] = quran.data.juz[1]; // the second juz' starts right after
  expect(lastVerse(quran, "juz", from)).toBe(quran.index(sura, aya) - 1);
  expect(lastVerse(quran, "juz", quran.index(sura, aya))).toBeGreaterThan(quran.index(sura, aya));
  expect(ref("juz", quran.index(112, 1))).toEqual([114, quran.data.suras[113].ayas]);
  for (const stop of ["never", "verse", "30"] as const) expect(lastVerse(quran, stop, from)).toBe(Infinity);
});

test("recitation: sura files by number, and audio only from the reciters' CDN", () => {
  expect(audioUrl(RECITERS[0], 2)).toBe("https://cdn.mp3quran.net/audio/mahmoud-husary/r5/002.mp3");
  expect(AUDIO_ORIGINS).toEqual(["https://cdn.mp3quran.net"]);
});

test("recitation: every reciter's timings are carried, in order through each sura", () => {
  for (const reciter of RECITERS) {
    const file = new URL(`../app/ui/public/recitations/${reciter.id}.json`, import.meta.url);
    const carried = JSON.parse(readFileSync(file, "utf8")) as Timings;
    expect(carried.riwaya, reciter.id).toBe(reciter.riwaya);
    expect(carried.suras.length, reciter.id).toBe(114);
    for (const [k, flat] of carried.suras.entries()) {
      if (reciter.riwaya === quran.data.riwaya)
        expect(flat.length / 2, `${reciter.id} ${k + 1}`).toBe(quran.data.suras[k].ayas);
      for (let v = 0; v < flat.length; v += 2)
        expect(flat[v + 1], `${reciter.id} ${k + 1}:${v / 2 + 1}`).toBeGreaterThan(flat[v]);
    }
  }
});
