// What the study companion is: its instructions and its tools. The agent (Claude, Codex or opencode, through
// acp-chat) gets the instructions from the local server (app/serve.ts) and calls the tools in a process of
// their own (app/chat-tools.ts), which reads the verified text (src/quran.ts) and nothing else.
//
// Two tools act on the reader beside the chat: open_verse and set_test_mode. They only check their input and
// say what they did; the page sees each call (acp-chat's "tool" event) and does it (app/ui/main.ts, `follow`).

import type { Tool } from "@sigmasd/acp-chat/tools";
import type { Quran, Verse } from "./quran.ts";
import { FIRST, riwayaOf, type Riwaya } from "./riwayat.ts";

/** The tool server's name: the agent sees the tools as hifz's (mcp__hifz__open_verse…). */
export const SERVER = "hifz";

/** What the agent is told: the companion's instructions, for the mushaf of `riwaya` (src/riwayat.ts). */
export const instructions = (
  riwaya: Riwaya,
) => `You are a study companion inside a Quran memorization (hifz) app. Beside you, the user has the mushaf open in a reader; you can drive it with your tools.

${riwaya.companion.mushaf} Your tools answer from this mushaf. The user can switch the reader to another riwaya; the line about the reader at the start of their messages names the one it shows, and gives the place in this mushaf's numbers. Yours stay this mushaf's too: the app finds them in the one shown.

Quran text — the one strict rule:
- Never write a verse, or part of one, from memory: ${riwaya.companion.memory}. Arabic Quran text you show must come from a tool result (get_verses, get_page, search_quran, find_similar_verses) in this conversation, copied exactly, diacritics included. If you have not fetched it, fetch it first. A memorizer who learns a wrong letter from you will carry it for years.
- Always give the reference with any verse you quote, written as sura:aya (2:255) or a range (2:255-257): the app turns these into links that open the verse in the mushaf.
- When you only need to point at a verse, call open_verse so the user sees it in the mushaf instead of quoting it.

How to help:
- The user's messages may start with a line like "[reader: riwaya Qalun 'an Nafi', page 5, sura 2 Al-Baqara, selected 2:30, test mode show]" telling you what they are looking at right now. "This verse" means the selected one.
- Explaining meaning: word-by-word meaning, grammar, roots, how the verse connects to the ones around it, and the flow of the sura's themes. These make verses stick. Say plainly that your explanation is an aid to understanding, and name classical tafsir (al-Tabari, Ibn Kathir, al-Sa'di…) when the user should check something important. Do not issue fatwas.
- Similar verses (mutashabihat) are where memorizers slip most: use find_similar_verses, then point out precisely what differs (a word, its order, a letter) and give a memorable reason or cue tied to each verse's context.
- Testing: when asked to test the user, use set_test_mode to hide the text in the reader, ask what comes next or how a verse continues, and reveal with open_verse or set_test_mode "show" when done. Judge their answers only against the fetched text.
- Planning: help plan daily new memorization, recent review and old review, realistically for their time.
- Pronunciation and tajweed: ${riwaya.companion.tajweed} You can point rules out in the fetched text, but you cannot hear the user: a teacher should check their recitation.

Layout, so the Arabic stays readable beside English:
- Put each quoted verse on a line of its own, its reference after it: 2:255.
- When comparing similar verses, give each verse its own line, then the differences as a list, one difference per bullet (which verse has which word). Don't run several Arabic fragments through one English sentence.
- Arabic words inside English: as few as needed, and not in bold.

You have no other tools than these: no files, no web. Answer in the user's language. Be concise: short paragraphs, no filler.`;

/** The tools' names, for the agent's permission policy (a test checks they're the tools'). */
export const TOOL_NAMES = [
  "open_verse",
  "get_verses",
  "get_page",
  "search_quran",
  "find_similar_verses",
  "set_test_mode",
];

export type TestMode = "show" | "first_word" | "hidden";

/** An input the model should fix: its message goes back to it. */
export class ToolError extends Error {}

const integer = (description: string) => ({ type: "integer" as const, description });

const out = (v: Verse) => ({ ref: `${v.sura}:${v.aya}`, page: v.page, text: v.text });

/** The companion's tools, on the verified text. Each answers JSON. */
export function tools(quran: Quran): Tool[] {
  const riwaya = riwayaOf(quran.data.riwaya) ?? FIRST;
  const number = (
    input: Record<string, unknown>,
    key: string,
    min: number,
    max: number,
    fallback?: number,
  ) => {
    const v = input[key] ?? fallback;
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max)
      throw new ToolError(`${key} must be an integer from ${min} to ${max}`);
    return v;
  };
  const sura = (input: Record<string, unknown>) => number(input, "sura", 1, 114);
  const aya = (input: Record<string, unknown>, s: number, key: string, fallback?: number) =>
    number(input, key, 1, quran.data.suras[s - 1].ayas, fallback);
  const range = (input: Record<string, unknown>) => {
    const s = sura(input);
    const from = aya(input, s, "from_aya");
    const to = Math.max(from, aya(input, s, "to_aya", from));
    return { s, from, to };
  };

  return [
    {
      name: "open_verse",
      description:
        "Show a verse (or a range in one sura) in the user's mushaf reader: turns to its page and highlights it. Use to point at verses instead of quoting them.",
      input: {
        sura: integer("Sura number, 1-114"),
        from_aya: integer("First verse"),
        to_aya: integer("Last verse; leave out for one verse"),
      },
      optional: ["to_aya"],
      run: (input) => {
        const { s, from, to } = range(input);
        return JSON.stringify({
          opened: `${s}:${from}${to > from ? `-${to}` : ""}`,
          page: quran.pageOf(s, from),
        });
      },
    },
    {
      name: "get_verses",
      description: `The exact text (riwaya of ${riwaya.name.en}, King Fahd Complex) of verses sura:from_aya to to_aya, at most 40 verses, with their mushaf page. The only source of Quran text you may quote.`,
      input: {
        sura: integer("Sura number, 1-114"),
        from_aya: integer("First verse"),
        to_aya: integer("Last verse"),
      },
      optional: ["to_aya"],
      run: (input) => {
        const { s, from, to } = range(input);
        if (to - from >= 40) throw new ToolError("at most 40 verses per call");
        const info = quran.data.suras[s - 1];
        return JSON.stringify({
          sura: `${s} ${info.tname} (${info.name})`,
          verses: quran.range(s, from, to).map(out),
        });
      },
    },
    {
      name: "get_page",
      description: `All verses on a page of the ${riwaya.name.en} mushaf (1-604, the King Fahd Complex's printing), exact text. Memorizers usually work page by page.`,
      input: { page: integer("Page number, 1-604") },
      run: (input) => {
        const p = number(input, "page", 1, 604);
        return JSON.stringify({ page: p, verses: quran.page(p).map(out) });
      },
    },
    {
      name: "search_quran",
      description:
        "Find verses containing an Arabic word or phrase, in the mushaf's spelling or today's (diacritics and hamza shapes are ignored). Returns the count and up to `limit` verses with exact text; `closest` when no verse has those words and these have the nearest ones.",
      input: {
        query: { type: "string", description: "Arabic words to find" },
        limit: integer("Most verses to return, 1-30 (10)"),
      },
      optional: ["limit"],
      run: (input) => {
        const q = input.query;
        if (typeof q !== "string" || !q.trim()) throw new ToolError("query must be Arabic text");
        const r = quran.search(q, number(input, "limit", 1, 30, 10));
        return JSON.stringify({
          total: r.total,
          shown: r.verses.length,
          ...(r.close ? { closest: true } : {}),
          verses: r.verses.map(out),
        });
      },
    },
    {
      name: "find_similar_verses",
      description:
        "Verses elsewhere in the Quran that share wording with sura:aya (mutashabihat candidates), each with its exact text, a similarity score and the longest phrase they share.",
      input: {
        sura: integer("Sura number, 1-114"),
        aya: integer("Verse number"),
        limit: integer("Most verses to return, 1-15 (8)"),
      },
      optional: ["limit"],
      run: (input) => {
        const s = sura(input);
        const a = aya(input, s, "aya");
        const r = quran.similar(s, a, number(input, "limit", 1, 15, 8));
        return JSON.stringify({
          verse: out(quran.verse(quran.index(s, a))),
          similar: r.map((x) => ({ ...out(x.verse), score: x.score, shared_phrase: x.shared })),
        });
      },
    },
    {
      name: "set_test_mode",
      description:
        "Change how the reader shows verses so the user can test themself: 'show' (normal), 'first_word' (only each verse's first word visible), 'hidden' (all text hidden; the user taps a verse to reveal it).",
      input: { mode: { type: "string", enum: ["show", "first_word", "hidden"] } },
      run: (input) => {
        const m = input.mode;
        if (m !== "show" && m !== "first_word" && m !== "hidden")
          throw new ToolError("mode must be show, first_word or hidden");
        return JSON.stringify({ mode: m });
      },
    },
  ];
}

/**
 * What a finished call to a reader tool asks the page to do, from its title and answer as the agent reports
 * them; null for any other call. Titles differ by agent: mcp__hifz__open_verse (Claude), hifz_open_verse
 * (opencode), mcp.hifz.open_verse (Codex).
 */
export function readerAction(
  title: string,
  output: string | undefined,
): { open: { sura: number; from: number; to: number } } | { mode: TestMode } | null {
  const name = /(?:^|[^A-Za-z0-9])(open_verse|set_test_mode)(?![A-Za-z0-9_])/.exec(title)?.[1];
  if (!name || !output) return null;
  let answer: { opened?: unknown; mode?: unknown };
  try {
    answer = JSON.parse(output) as typeof answer;
  } catch {
    return null; // an error message: nothing done
  }
  if (name === "open_verse" && typeof answer.opened === "string") {
    const m = /^(\d+):(\d+)(?:-(\d+))?$/.exec(answer.opened);
    return m ? { open: { sura: Number(m[1]), from: Number(m[2]), to: Number(m[3] ?? m[2]) } } : null;
  }
  if (
    name === "set_test_mode" &&
    (answer.mode === "show" || answer.mode === "first_word" || answer.mode === "hidden")
  )
    return { mode: answer.mode };
  return null;
}
