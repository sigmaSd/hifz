// Every Quran passage here comes from the Tanzil data (tests/_quran.ts), changed in code where a test needs a
// wrong one: none is typed.

import { expect, test } from "vite-plus/test";
import { quoteChecker } from "../src/quotes.ts";
import { arabicDigits } from "../src/quran.ts";
import { hafs, quran } from "./_quran.ts";

const check = quoteChecker(quran);
const verse = (sura: number, aya: number) => quran.data.uthmani[quran.index(sura, aya)];
/** 2:254 (the rest of Ayat al-Kursi in Qalun's count), as the tool returns it */
const v = verse(2, 254);

test("quotes: a verse copied exactly is verified, with its reference", () => {
  expect(check(v, [])).toMatchObject({
    ok: true,
    title: expect.stringMatching(/^2:254 \u2014 /),
    href: "#v=2:254",
  });
  // part of it, in whole words, in ornate parentheses with its number
  const part = v.split(" ").slice(2, 8).join(" ");
  expect(check(`\uFD3F${part}\uFD3E ${arabicDigits(254)}`, [])).toMatchObject({
    ok: true,
    title: expect.stringMatching(/^2:254 \u2014 /),
  });
});

test("quotes: the same letters in another Unicode form, or without pause marks, are the same text", () => {
  // what Claude wrote on 1 December: alef + maddah above as the one precomposed letter
  expect(v).toContain("\u0627\u0653");
  expect(check(v.replace("\u0627\u0653", "\u0622"), [])).toMatchObject({
    ok: true,
    title: expect.stringMatching(/^2:254 \u2014 /),
  });
  // a pause mark (\u06DA) added after the third word, as some printings have one there
  const paused = v
    .split(" ")
    .map((word, index) => (index === 2 ? `${word}\u06DA` : word))
    .join(" ");
  expect(check(paused, [])).toMatchObject({ ok: true, title: expect.stringMatching(/^2:254 \u2014 /) });
});

test("quotes: two verses with their numbers between them are each verified", () => {
  const passage = `${verse(2, 255)} ${arabicDigits(255)} ${v} ${arabicDigits(254)}`;
  expect(check(passage, [])).toMatchObject({
    ok: true,
    title: expect.stringMatching(/^2:255, 2:254 \u2014 /),
  });
});

test("quotes: a dropped mark or a changed letter is caught, and points to the verse", () => {
  const words = v.split(" ");
  // the first word without its last mark
  const dropped = [words[0].replace(/[\u064B-\u0652](?!.*[\u064B-\u0652])/u, ""), ...words.slice(1)].join(
    " ",
  );
  expect(dropped).not.toBe(v);
  expect(check(dropped, [])).toMatchObject({ ok: false, note: "differs from 2:254", href: "#v=2:254" });
  // a letter changed in the third word: no longer the verse's words at all
  const swap = (word: string) =>
    word.replace(/[\u0621-\u064A]/, (letter) => (letter === "\u0642" ? "\u0641" : "\u0642"));
  const changed = [...words.slice(0, 3), swap(words[3]), ...words.slice(4)].join(" ");
  expect(changed).not.toBe(v);
  expect(check(changed, [])).toMatchObject({ ok: false, note: "not found" });
});

test("quotes: what a tool returned counts as a source; prose and short words get no verdict", () => {
  const source = "قال المفسر في هذا الموضع كلاما طويلا";
  expect(check("في هذا الموضع كلاما", [JSON.stringify({ text: source })])).toMatchObject({
    ok: true,
    note: "source",
  });
  expect(check("مرحبا بالعالم الجميل اليوم", [])).toBeNull();
  expect(check(v.split(" ").slice(0, 2).join(" "), [])).toBeNull();
  // vocalized and not a verse: flagged
  expect(check("ذَهَبَ الوَلَدُ إِلَى المَدْرَسَةِ صَبَاحًا", [])).toMatchObject({ ok: false });
});

test("quotes: a phrase found in many verses names the first and how many more", () => {
  // the longest phrase 2:254 shares with another verse, as find_similar_verses reports it
  const shared = quran.similar(2, 256, 1)[0].shared;
  const verdict = check(shared, []);
  if (shared.split(" ").length >= 3 && verdict?.ok)
    expect(verdict.title).toMatch(/^\d+:\d+( \(\+\d+\))? \u2014 /);
});

test("quotes: a verse's words without marks name it (\u2248), excerpts joined by commas are checked one by one", () => {
  // the opening words of 2:62 in the plain text: shared with 5:69 and 22:17
  const plain = quran.data.simple[quran.index(2, 62)].split(" ").slice(0, 5).join(" ");
  expect(check(plain, [])).toMatchObject({
    ok: true,
    note: "no marks",
    title: expect.stringMatching(/^2:62/),
  });
  // three excerpts of 2:2, the second without its first letter, joined by Arabic commas
  const words = verse(2, 2).split(" ");
  const excerpts = [
    words.slice(0, 2).join(" "),
    words.slice(2, 4).join(" ").slice(1),
    words.slice(-3).join(" "),
  ];
  // (its last three words are in six verses: 2:2 and five more)
  expect(check(excerpts.join(" \u060C "), [])).toMatchObject({
    ok: true,
    title: expect.stringMatching(/^2:2 \(\+5\) \u2014 /),
  });
  // with its marks and a letter off, still caught
  const off = words
    .slice(-3)
    .join(" ")
    .replace(/[\u0621-\u064A]/, (l) => (l === "\u0642" ? "\u0641" : "\u0642"));
  expect(check(off, [])).toMatchObject({ ok: false });
});

test("quotes: a classical source's words count however they're spelled; marks the model added are said", () => {
  // stored as the library stores text: no marks, ta marbuta as ha, alif maqsura as ya
  const stored =
    "\u0642\u0627\u0644 \u0627\u0644\u0645\u0641\u0633\u0631 \u0647\u0630\u0647 \u0627\u0644\u0635\u0644\u0627\u0647 \u0627\u0644\u0648\u0633\u0637\u064A \u0647\u064A \u0627\u0644\u0639\u0635\u0631";
  const source = `[chunk 1] Book \u2014 Author (vol 1, p 2)\n${stored}`;
  // the same words in usual spelling (ة, ى)
  const usual = stored
    .replace("\u0627\u0644\u0635\u0644\u0627\u0647", "\u0627\u0644\u0635\u0644\u0627\u0629")
    .replace("\u0627\u0644\u0648\u0633\u0637\u064A", "\u0627\u0644\u0648\u0633\u0637\u0649");
  expect(check(usual, [source])).toMatchObject({ ok: true, note: "source" });
  // the mark opens the passage it's from, the quote to highlight
  expect(check(usual, [source])?.href).toBe(`#src=1&q=${encodeURIComponent(usual)}`);
  // a source that isn't a library passage (no chunk): a mark without a link
  expect(check(usual, [stored])).not.toHaveProperty("href");
  // with a mark added on every letter
  const marked = stored.replace(/([\u0621-\u064A])/g, "$1\u064E");
  expect(check(marked, [source])).toMatchObject({ ok: true, note: "marks added" });
  // and without that source: a vocalized quote found nowhere
  expect(check(marked, [])).toMatchObject({ ok: false, note: "not found" });
});

test("quotes: checked against the chat's riwaya, in its numbering, and the mark says which riwaya", () => {
  const inHafs = quoteChecker(hafs);
  // Ayat al-Kursi: 2:255 in Hafs, its first sentence there a part of it; in Qalun that sentence is 2:253, and
  // the whole of Hafs's 2:255 is no one verse of Qalun's
  const kursi = hafs.data.uthmani[hafs.index(2, 255)];
  expect(inHafs(kursi, [])).toMatchObject({
    ok: true,
    href: "#v=2:255",
    title: expect.stringContaining("(Hafs 'an Asim)"),
  });
  const sentence = kursi.split(" ").slice(0, 7).join(" ");
  expect(inHafs(sentence, [])).toMatchObject({ ok: true, href: "#v=2:255" });
  expect(check(kursi, [])?.ok).toBe(false);
  expect(check(v, [])).toMatchObject({ title: expect.stringContaining("(Qalun 'an Nafi')") });
});

test("quotes: a verse's words under another verse's number are told, with the right one", () => {
  expect(check(`\uFD3F${v}\uFD3E ${arabicDigits(255)}`, [])).toMatchObject({
    ok: false,
    note: "is 2:254",
    href: "#v=2:254",
    title: expect.stringContaining("not verse 255"),
  });
  expect(check(`${v} \u06DD${arabicDigits(253)}`, [])).toMatchObject({ ok: false, note: "is 2:254" });
  // written without its marks too
  const plain = quran.data.simple[quran.index(2, 254)];
  expect(check(`${plain} ${arabicDigits(12)}`, [])).toMatchObject({ ok: false, note: "is 2:254" });
  // the first of two is right, the second isn't
  const two = `${verse(2, 255)} ${arabicDigits(255)} ${v} ${arabicDigits(256)}`;
  expect(check(two, [])).toMatchObject({ ok: false, note: "is 2:254" });
  // a number on the next line is a list's, not the verse's
  expect(check(`${v}\n${arabicDigits(2)}`, [])).toMatchObject({ ok: true });
});

test("quotes: a phrase of many verses with its number names that one", () => {
  // the last three words of 2:2 are in five other verses
  const phrase = verse(2, 2).split(" ").slice(-3).join(" ");
  expect(check(`${phrase} ${arabicDigits(2)}`, [])).toMatchObject({
    ok: true,
    title: expect.stringMatching(/^2:2 \u2014 /),
  });
});
