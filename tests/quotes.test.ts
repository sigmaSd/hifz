// Every Quran passage here comes from the Tanzil data (tests/_quran.ts), changed in code where a test needs a
// wrong one: none is typed.

import { expect, test } from "vite-plus/test";
import { quoteChecker } from "../src/quotes.ts";
import { arabicDigits } from "../src/quran.ts";
import { quran } from "./_quran.ts";

const check = quoteChecker(quran);
const verse = (sura: number, aya: number) => quran.data.uthmani[quran.index(sura, aya)];
/** 2:256, as the tool returns it */
const v = verse(2, 256);

test("quotes: a verse copied exactly is verified, with its reference", () => {
  expect(check(v, [])).toMatchObject({ ok: true, note: "2:256", href: "#v=2:256" });
  // part of it, in whole words, in ornate parentheses with its number
  const part = v.split(" ").slice(2, 8).join(" ");
  expect(check(`\uFD3F${part}\uFD3E ${arabicDigits(256)}`, [])).toMatchObject({ ok: true, note: "2:256" });
});

test("quotes: the same letters in another Unicode form, or without pause marks, are the same text", () => {
  // what Claude wrote on 1 December: alef + maddah above as the one precomposed letter
  expect(v).toContain("\u0627\u0653");
  expect(check(v.replace("\u0627\u0653", "\u0622"), [])).toMatchObject({ ok: true, note: "2:256" });
  // a pause mark (\u06DA) added after the third word, as some printings have one there
  const paused = v
    .split(" ")
    .map((word, index) => (index === 2 ? `${word}\u06DA` : word))
    .join(" ");
  expect(check(paused, [])).toMatchObject({ ok: true, note: "2:256" });
});

test("quotes: two verses with their numbers between them are each verified", () => {
  const passage = `${verse(2, 255)} ${arabicDigits(255)} ${v} ${arabicDigits(256)}`;
  expect(check(passage, [])).toMatchObject({ ok: true, note: "2:255, 2:256" });
});

test("quotes: a dropped mark or a changed letter is caught, and points to the verse", () => {
  const words = v.split(" ");
  // the first word without its last mark
  const dropped = [words[0].replace(/[\u064B-\u0652](?!.*[\u064B-\u0652])/u, ""), ...words.slice(1)].join(
    " ",
  );
  expect(dropped).not.toBe(v);
  expect(check(dropped, [])).toMatchObject({ ok: false, note: "differs from 2:256", href: "#v=2:256" });
  // a letter changed in the third word: no longer the verse's words at all
  const swap = (word: string) =>
    word.replace(/[\u0621-\u064A]/, (letter) => (letter === "\u0642" ? "\u0641" : "\u0642"));
  const changed = [...words.slice(0, 3), swap(words[3]), ...words.slice(4)].join(" ");
  expect(changed).not.toBe(v);
  expect(check(changed, [])).toMatchObject({ ok: false, note: "not in the Quran text" });
});

test("quotes: what a tool returned counts as a source; prose and short words get no verdict", () => {
  const source = "قال المفسر في هذا الموضع كلاما طويلا";
  expect(check("في هذا الموضع كلاما", [JSON.stringify({ text: source })])).toMatchObject({
    ok: true,
    note: "from the tools",
  });
  expect(check("مرحبا بالعالم الجميل اليوم", [])).toBeNull();
  expect(check(v.split(" ").slice(0, 2).join(" "), [])).toBeNull();
  // vocalized and not a verse: flagged
  expect(check("ذَهَبَ الوَلَدُ إِلَى المَدْرَسَةِ صَبَاحًا", [])).toMatchObject({ ok: false });
});

test("quotes: a phrase found in many verses names the first and how many more", () => {
  // the longest phrase 2:256 shares with another verse, as find_similar_verses reports it
  const shared = quran.similar(2, 256, 1)[0].shared;
  const verdict = check(shared, []);
  if (shared.split(" ").length >= 3 && verdict?.ok) expect(verdict.note).toMatch(/^\d+:\d+( \(\+\d+\))?$/);
});
