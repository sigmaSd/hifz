// The riwayat: each one data (src/riwayat.ts), each one's things kept apart, and what was kept before Hifz had
// riwayat still Qalun's.

import { expect, test } from "vite-plus/test";
import { RECITERS } from "../src/recitation.ts";
import { chatKey, chatRiwaya, FIRST, RIWAYAT, riwayaOf, storageKey } from "../src/riwayat.ts";
import { hafs, quran } from "./_quran.ts";

test("riwayat: Qalun first (what was kept before is its), then Hafs, each its own count", () => {
  expect(RIWAYAT.map((r) => r.id)).toEqual(["qalun", "hafs"]);
  expect(FIRST.id).toBe("qalun");
  expect(riwayaOf("hafs")?.count).toEqual({ name: "Kufan", verses: 6236 });
  expect(riwayaOf("warsh")).toBeUndefined();
  // the built texts are the riwayat's, their counts checked
  expect(quran.data.riwaya).toBe("qalun");
  expect(quran.verseCount).toBe(riwayaOf("qalun")!.count.verses);
  expect(hafs.verseCount).toBe(riwayaOf("hafs")!.count.verses);
  expect(hafs.data.juz).toEqual(riwayaOf("hafs")!.juz);
});

test("riwayat: the page keeps each one's things apart; Qalun's under the names they had", () => {
  const qalun = riwayaOf("qalun")!;
  const other = riwayaOf("hafs")!;
  expect(storageKey("hifz.study", qalun)).toBe("hifz.study");
  expect(storageKey("hifz.study", other)).toBe("hifz.study.hafs");
  expect(chatKey(qalun)).toBe("hifz");
  expect(chatKey(other)).toBe("hifz.hafs");
  expect(chatRiwaya("hifz")).toBe(qalun);
  expect(chatRiwaya("hifz.hafs")).toBe(other);
  expect(chatRiwaya("digest")).toBeUndefined();
  expect(chatRiwaya(undefined)).toBeUndefined();
});

test("riwayat: every reciter is one riwaya's, each id once (its timings' file, its kept suras' folder)", () => {
  const ids = RECITERS.map((r) => r.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const riwaya of RIWAYAT) {
    expect(riwaya.reciters.length).toBeGreaterThan(0);
    for (const reciter of riwaya.reciters) expect(reciter.riwaya).toBe(riwaya.id);
  }
  // the ids of Qalun's from before riwayat: the timings and the suras kept under them are still theirs
  expect(riwayaOf("qalun")!.reciters.map((r) => r.id)).toEqual(["husary", "hudhaifi", "dokali"]);
});
