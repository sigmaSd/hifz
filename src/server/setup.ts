// What the companion's agent gets, for the server (src/server/hifz.ts) and the eval (tools/eval.ts): the
// instructions and hifz's own Quran tools, plus the classical library when the config names its folder
// (local/config.json in the checkout, config.json in the desktop app's data folder):
//
//   { "shamela": "/home/me/dev/shamela" }
//
// The folder holds the Maktabati/shamela-bm25 index (bm25_shamela.db, 23 GB) and its lookup table (meta.db):
// an offline copy of al-Maktaba al-Shamela, 8,589 books. Its tools are src/shamela.ts, served by
// app/shamela-tools.ts. It's optional: without it hifz works as before.

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import type { Setup, ToolServer } from "@sigmasd/acp-chat";
import { INSTRUCTIONS, SERVER, TOOL_NAMES } from "../companion.ts";

/** The config: the classical library's folder; a speech model other than the shared one. */
export type Config = { shamela?: string; speech?: string };

/**
 * The speech model dictation uses unless local/config.json names another (a transcribe.cpp GGUF, shared with
 * acp-chat's other apps): Cohere Transcribe 2, for Arabic and English (and 12 more), about half a second a
 * sentence here. It's told the language picked next to the microphone; on Auto it detects it itself.
 */
export const SPEECH_MODEL = `${homedir()}/.local/share/acp-chat/models/cohere-transcribe-2.0-Q4_K_M.gguf`;

/**
 * Where the model comes from, when it isn't on this computer: the chat's microphone offers to fetch it
 * (acp-chat checks it against its sha256, Hugging Face's own for the file).
 */
export const SPEECH_SOURCES = {
  [SPEECH_MODEL]: {
    url: "https://huggingface.co/handy-computer/cohere-transcribe-2.0-gguf/resolve/main/cohere-transcribe-2.0-Q4_K_M.gguf",
    sha256: "27ce7f9d9a69bf00353e8d69a17a4a79f070fad993a3e836ab76514589da8890",
    bytes: 1_404_711_296,
  },
};

/** The languages offered to pick for dictation, beside Auto. */
export const DICTATION_LANGUAGES = ["ar", "en"];

/** The library's tools, as its server names them. */
export const SHAMELA_TOOLS = ["search", "read", "find_books", "list_categories"];

export const SHAMELA_INSTRUCTIONS = `Classical sources: you also have the shamela tools (search, read, find_books, list_categories), an offline copy of al-Maktaba al-Shamela: tafsir, hadith and their commentaries, qira'at and tajweed, Arabic language.
- For meaning, tafsir, occasions of revelation, readings (qira'at) and tajweed rules, look the verse up before explaining: search in Arabic as classical authors write it (the books are stored without diacritics, ة as ه, ى as ي), in the category التفسير (or التجويد والقراءات, كتب السنة, شروح الحديث), then read the most promising passages. Several short searches beat one long one.
- Name the book and its author in your sentence, and cite the passage you used right after it by its chunk number in brackets: قال السيوطي في الدر المنثور [shamela/941116]. The app turns [shamela/<chunk>] into a link that opens that passage for the user to read, so cite the chunk where the words are (from search or read), one per claim. Never cite a book, page or view you didn't read here.
- Quote the books exactly as the tools return them. Quran text still comes only from get_verses (the books' copies have no diacritics, and most follow Hafs).
- The books usually number verses by the Kufan count (Hafs's): find the verse they mean by its words, and give the user Qalun's number from your tools.
- For Qalun's reading of a word, search the qira'at books (التجويد والقراءات) for Nafi' and Qalun (نافع، قالون).
- Where scholars differ, give the views and who holds them.
- If the shamela tools fail, say you can't consult the books right now, and answer more cautiously.`;

export function loadConfig(file: string): Config {
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Config;
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`);
  }
}

/**
 * How hifz starts one of its scripts as a process of its own: the agent's tool servers (MCP over stdio), and
 * the library's lookup builder (app/shamela-meta.ts). Node on the script in the checkout (checkoutTools),
 * Electron's own Node on the bundled one in the desktop app.
 */
export type ToolCommand = (script: "chat-tools" | "shamela-tools" | "shamela-meta" | "shamela-original") => {
  command: string;
  args: string[];
  env?: Record<string, string>;
};

/** The checkout's tool servers: app/chat-tools.ts and app/shamela-tools.ts, run by this Node. */
export const checkoutTools =
  (root: string): ToolCommand =>
  (script) => ({ command: process.execPath, args: [`${root}app/${script}.ts`] });

/** The library's folder holds both files it needs: else a message saying what's missing. */
export function checkShamela(folder: string): string | null {
  const missing = ["bm25_shamela.db", "meta.db"].filter((file) => !existsSync(`${folder}/${file}`));
  return missing.length > 0 ? `${folder} has no ${missing.join(" or ")}` : null;
}

/** The companion's setup: its tools, and the library's when it's here or on the user's computer (`remote`, its
 *  Hifz's address over Tailscale: the Android app). */
export function companionSetup(config: Config, tool: ToolCommand, remote: string | null = null): Setup {
  const toolServers: ToolServer[] = [{ name: SERVER, ...tool("chat-tools"), tools: TOOL_NAMES }];
  const library: Record<string, string> | null = config.shamela
    ? { SHAMELA_DATA: config.shamela }
    : remote
      ? { SHAMELA_REMOTE: remote }
      : null;
  if (library) {
    const run = tool("shamela-tools");
    toolServers.push({ name: "shamela", ...run, env: { ...run.env, ...library }, tools: SHAMELA_TOOLS });
  }
  return {
    instructions: library ? `${INSTRUCTIONS}\n\n${SHAMELA_INSTRUCTIONS}` : INSTRUCTIONS,
    toolServers,
  };
}
