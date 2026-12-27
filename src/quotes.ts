// Checks the Arabic the companion writes against the verified text (of the chat's riwaya). Its tools return verses exactly, but the
// model writes its answer itself: it may retype a verse rather than copy it (seen on 1 December 2026, the
// same letters with one encoded differently), or quote one from memory. acp-chat's panel hands each
// right-to-left passage of a finished answer to `quoteChecker`, and shows the verdict beside it.
//
// A passage is cut at verse numbers, ۝ and ﴿ ﴾, and each piece must be, in order:
//   1. the verified text, letter for letter (after Unicode normalization; pause marks like ۚ don't count): ✓
//   2. else what one of the answer's tools returned (a source's text), letter for letter or in usual spelling ✓
//      (a passage of the classical library: the mark opens it, the quote highlighted: #src=<chunk>&q=<quote>)
//   3. else the same words as a verse: written without marks, "≈ ref" (a phrase named, not the mushaf's
//      text); with other letters or marks, ⚠ (it claims to be the text and isn't)
// A piece that's none of these is "not found" if it looks like a quote (vocalized, or in ﴿ ﴾);
// unvocalized prose gets no verdict, and neither does anything under three words.
// The verdicts' words are the page's (app/ui/strings.ts, translated): the page passes its own `say`.

import type { Verdict } from "@sigmasd/acp-chat/element";
import { UI_SOURCE } from "../app/ui/strings.ts";
import { fill } from "./i18n.ts";
import { normalizeArabic, type Quran } from "./quran.ts";
import { FIRST, riwayaOf } from "./riwayat.ts";
import { chunkWith } from "./shamela.ts";

/** Pause marks (\u06D6 \u06D7 \u06D8 \u06D9 \u06DA \u06DB \u06DC), \u06DE and \u06E9: signs for recitation, not part of the words. */
const PAUSES = /[\u06D6-\u06DC\u06DE\u06E9]/g;
/** Where a passage is cut: verse numbers (Arabic-Indic or Western), the end-of-verse sign, the ornate
 * parentheses, and the marks that join excerpts (Arabic comma and semicolon, ellipsis, Urdu full stop). */
const CUT = String.raw`\u0660-\u0669\u06F0-\u06F90-9\u06DD\uFD3E\uFD3F\u060C\u061B\u2026\u06D4`;
/** A piece, and the verse's number when it's given right after it, on the same line. */
const PIECE = new RegExp(
  String.raw`([^${CUT}]+)(?:[\u06DD\uFD3E\uFD3F ]*([\u0660-\u0669\u06F0-\u06F90-9]+))?`,
  "g",
);
/** A number in any of these digits: each one's place in its row is its value. */
const numberOf = (digits: string) => Number([...digits].map((d) => d.codePointAt(0)! & 15).join(""));
const MARKS = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const LETTERS = /[\u0621-\u063A\u0641-\u064A\u0671-\u06D3]/g;

/** Runs of right-to-left text in an answer, as acp-chat's panel marks them (for checking outside the page). */
const RTL = String.raw`\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF`;
const RTL_RUN = new RegExp(`[${RTL}](?:[${RTL}\\s\\u200C\\u200D]*[${RTL}])?`, "g");
export const passages = (text: string): string[] => text.match(RTL_RUN) ?? [];

/** Letter for letter, but in one Unicode form, without pause marks, punctuation or extra spaces. */
export function exact(text: string): string {
  return text
    .normalize("NFC")
    .replace(PAUSES, "")
    .replace(/[^\p{L}\p{M}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const words = (text: string) => (text ? text.split(" ").length : 0);
/** Inside `text` as whole words. */
const within = (text: string, piece: string) => ` ${text} `.includes(` ${piece} `);

/** The words of the verdicts (app/ui/strings.ts): the page's language there, English here (the eval, the tests). */
export type QuoteKey = Extract<keyof typeof UI_SOURCE, `quote${string}`>;
export type Say = (key: QuoteKey, vars?: Record<string, unknown>) => string;
const english: Say = (key, vars) => fill(UI_SOURCE[key], vars);

export function quoteChecker(
  quran: Quran,
  say: Say = english,
): (passage: string, sources: string[]) => Verdict | null {
  const riwaya = riwayaOf(quran.data.riwaya) ?? FIRST;
  let verses: string[] | null = null;
  let skeletons: [string, string][] | null = null;

  const found = (piece: string): number[] => {
    verses ??= quran.data.uthmani.map(exact);
    const hits: number[] = [];
    verses.forEach((verse, index) => {
      if (within(verse, piece)) hits.push(index);
    });
    return hits;
  };
  const sameWords = (piece: string): number[] => {
    skeletons ??= quran.data.uthmani.map((verse, index) => [
      normalizeArabic(exact(verse)),
      normalizeArabic(quran.data.simple[index]),
    ]);
    const skeleton = normalizeArabic(piece);
    const hits: number[] = [];
    skeletons.forEach(([uthmani, simple], index) => {
      if (within(uthmani, skeleton) || within(simple, skeleton)) hits.push(index);
    });
    return hits;
  };
  const refOf = (index: number) => {
    const { sura, aya } = quran.ref(index);
    return `${sura}:${aya}`;
  };
  const refs = (hits: number[]) => `${refOf(hits[0])}${hits.length > 1 ? ` (+${hits.length - 1})` : ""}`;

  return (passage, sources) => {
    const quranLike = /[\uFD3E\uFD3F\u06DD]/.test(passage);
    const pieces = [...passage.matchAll(PIECE)]
      .map(([, text, digits]) => ({
        piece: exact(text),
        aya: digits && !/\n\s*$/.test(text) ? numberOf(digits) : null,
      }))
      .filter(({ piece }) => words(piece) >= 3);
    if (pieces.length === 0) return null;

    const verified: number[][] = [];
    let fromTools = false;
    /** Some piece had the verse's words without its marks. */
    let unmarked = false;
    /** Some piece had a source's words with marks the model added. */
    let marksAdded = false;
    /** The first piece found in a library passage: where the mark opens. */
    let opens: string | undefined;
    const fromSource = (piece: string) => {
      fromTools = true;
      if (opens) return;
      for (const source of sources) {
        const chunk = chunkWith(source, piece);
        if (chunk !== null) {
          opens = `#src=${chunk}&q=${encodeURIComponent(piece)}`;
          return;
        }
      }
    };
    /** The verses with that number, where one is given; the words of another verse under it are told. */
    const numbered = (hits: number[], aya: number | null): number[] =>
      aya === null ? hits : hits.filter((index) => quran.ref(index).aya === aya);
    const misnumbered = (hits: number[], aya: number): Verdict => {
      const ref = refOf(hits[0]);
      return {
        ok: false,
        note: say("quoteNumber", { ref }),
        href: `#v=${ref}`,
        title: say("quoteNumberTitle", { ref, n: aya, riwaya: riwaya.name.en }),
      };
    };
    for (const { piece, aya } of pieces) {
      const hits = found(piece);
      if (hits.length > 0) {
        const own = numbered(hits, aya);
        if (own.length === 0) return misnumbered(hits, aya!);
        verified.push(own);
        continue;
      }
      if (sources.some((source) => within(exact(source), piece))) {
        fromSource(piece);
        continue;
      }
      const letters = piece.match(LETTERS)?.length ?? 0;
      const marks = piece.match(MARKS)?.length ?? 0;
      const vocalized = letters > 0 && marks / letters >= 0.4;
      const near = sameWords(piece);
      if (near.length > 0 && !vocalized) {
        const own = numbered(near, aya);
        if (own.length === 0) return misnumbered(near, aya!);
        verified.push(own);
        unmarked = true;
        continue;
      }
      if (near.length > 0) {
        const ref = refOf(near[0]);
        return {
          ok: false,
          note: say("quoteDiffers", { ref }),
          href: `#v=${ref}`,
          title: say("quoteDiffersTitle", { ref }),
        };
      }
      // a source's words (the classical books are stored without marks, ة as ه, ى as ي): copied in usual
      // spelling, or with marks the model added (not from the source: say so)
      const skeleton = normalizeArabic(piece);
      if (sources.some((source) => within(normalizeArabic(exact(source)), skeleton))) {
        fromSource(piece);
        if (vocalized) marksAdded = true;
        continue;
      }
      if (quranLike || vocalized) {
        return {
          ok: false,
          note: say("quoteNotFound"),
          title: say("quoteNotFoundTitle"),
        };
      }
      return null; // prose, not a quote
    }
    if (verified.length === 0) {
      if (!fromTools) return null;
      const read = opens ? ` ${say("quoteOpenBook")}` : "";
      return {
        ...(marksAdded
          ? { ok: true, note: say("quoteMarksAdded"), title: `${say("quoteMarksAddedTitle")}${read}` }
          : { ok: true, note: say("quoteSource"), title: `${say("quoteSourceTitle")}${read}` }),
        ...(opens ? { href: opens } : {}),
      };
    }
    const first = refOf(verified[0][0]);
    return {
      ok: true,
      // the mark alone: the answer gives the reference itself, nearly always; the title says which
      note: unmarked ? say("quoteNoMarks") : "",
      href: `#v=${first}`,
      title: `${verified.map(refs).join(", ")} \u2014 ${say(unmarked ? "quoteNoMarksTitle" : "quoteExactTitle", { riwaya: riwaya.name.en })}`,
    };
  };
}
