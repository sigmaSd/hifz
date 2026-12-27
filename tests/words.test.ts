// Tilawa's words of Hafs as Qalun's (src/words.ts). Laid side by side here with the Complex's text of Hafs: Tilawa's
// own isn't in the repository.

import { expect, test } from "vite-plus/test";
import { Between } from "../src/between.ts";
import { pairWords, textOf, versesIn, Words } from "../src/words.ts";
import { hafs, quran } from "./_quran.ts";

const map = pairWords(textOf(hafs.data), textOf(quran.data));
const words = new Words(map, quran.data);
const at = (surah: number, ayah: number, word: number) => ({ surah, ayah, word });

test("words: Qalun has every word of Hafs but the basmala, two others, and one of its own", () => {
  expect(map.gaps.map(([, theirs, ours]) => [theirs, ours])).toEqual([
    [4, 0], // the basmala of the Fatiha isn't one of its verses
    [1, 0], // 40:26
    [1, 0], // 57:24
    [0, 1], // 72:16
  ]);
});

test("words: a word of Hafs is Qalun's, in Qalun's own verse", () => {
  expect(words.own(at(1, 7, 4))).toEqual(at(1, 6, 4));
  expect(words.own(at(1, 7, 5))).toEqual(at(1, 7, 1));
  expect(words.own(at(2, 255, 8))).toEqual(at(2, 254, 1));
  expect(words.own(at(57, 24, 11))).toEqual(at(57, 23, 10));
  expect(words.own(at(72, 16, 2))).toEqual(at(72, 16, 3));
  expect(words.own(at(114, 6, 3))).toEqual(at(114, 6, 3));
});

test("words: every verse of Qalun is started from the one of Hafs it's in", () => {
  expect(words.hafs(1, 1)).toEqual({ surah: 1, ayah: 2 });
  expect(words.hafs(2, 254)).toEqual({ surah: 2, ayah: 255 });
  textOf(quran.data).forEach((sura, s) =>
    sura.forEach((_, a) => {
      const verse = words.hafs(s + 1, a + 1);
      const own = words.own({ ...verse, word: 1 });
      expect([own.surah, own.ayah <= a + 1]).toEqual([s + 1, true]);
    }),
  );
});

test("words: what Qalun reads otherwise isn't a mistake, unless it's left out", () => {
  // 2:85, "ya'malun" where Hafs has "ta'malun"
  expect(words.mistake("wrong_word", at(2, 85, 49))).toBeNull();
  expect(words.mistake("omitted_word", at(2, 85, 49))).toEqual(at(2, 84, 49));
  // a word of Hafs alone, one of both
  expect(words.mistake("omitted_word", at(57, 24, 10))).toBeNull();
  expect(words.mistake("wrong_word", at(78, 1, 2))).toEqual(at(78, 1, 2));
});

test("words: a verse is found in the other riwaya by its words, whatever its number there", () => {
  const [theirs, ours] = [textOf(hafs.data), textOf(quran.data)];
  // Ayat al-Kursi is two verses in Qalun; the next ones are one number behind
  const kursi = versesIn(theirs[1], ours[1]);
  expect([kursi[254], kursi[255], kursi[0]]).toEqual([
    [253, 254],
    [255, 255],
    [1, 1],
  ]);
  const back = versesIn(ours[1], theirs[1]);
  expect([back[252], back[253], back[254]]).toEqual([
    [255, 255],
    [255, 255],
    [256, 256],
  ]);
  expect(versesIn(theirs[0], ours[0]).slice(0, 2)).toEqual([
    [1, 1],
    [1, 1],
  ]);
  // in every sura, one after the other, up to the last
  theirs.forEach((sura, s) => {
    const found = versesIn(sura, ours[s]);
    found.forEach(([from, to], k) => {
      expect(from >= 1 && from <= to && (k === 0 || from >= found[k - 1][1])).toBe(true);
    });
    expect(found.at(-1)![1]).toBe(ours[s].length);
  });
});

test("between: a reference in one mushaf is the same words in the other, there and back", () => {
  const here = new Between(hafs, quran);
  const there = new Between(quran, hafs);
  expect(here.ref(2, 255)).toBe("2:253-254");
  expect(there.ref(2, 253)).toBe("2:255");
  expect(here.ref(2, 285, 286)).toBe("2:284-285");
  expect(here.ref(2, 287)).toBeNull(); // no such verse
  expect(new Between(quran, quran).ref(2, 255, 257)).toBe("2:255-257");
  // every verse comes back to one that has it
  for (const [to, back, from] of [
    [here, there, hafs],
    [there, here, quran],
  ] as const)
    for (let i = 0; i < from.verseCount; i++) {
      const { sura, aya } = from.ref(i);
      // Hafs counts the Fatiha's basmala, Qalun doesn't: it opens the first verse
      if (from === hafs && sura === 1 && aya === 1) continue;
      const other = to.verses(sura, aya)!;
      const again = back.verses(sura, other.from, other.to)!;
      expect(again.from <= aya && aya <= again.to, `${sura}:${aya}`).toBe(true);
    }
});
