// What the companion's agent gets, for the local server (app/serve.ts) and the eval (tools/eval.ts): the
// instructions and hifz's own Quran tools, plus the classical library when local/config.json names its folder:
//
//   { "shamela": "/home/me/dev/shamela" }
//
// The folder holds the Maktabati/shamela-bm25 index (bm25_shamela.db, 23 GB) and its lookup table (meta.db):
// an offline copy of al-Maktaba al-Shamela, 8,589 books. Its tools are src/shamela.ts, served by
// app/shamela-tools.ts. It's optional: without it hifz works as before.

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import type { Setup, ToolServer } from "acp-chat";
import { INSTRUCTIONS, SERVER, TOOL_NAMES } from "../companion.ts";

/** local/config.json: the classical library's folder; a Whisper model other than the shared one. */
/** local/config.json: the classical library's folder; speech models other than the shared ones. */
export type Config = { shamela?: string; speech?: string; speechManual?: string };

/**
 * The speech model dictation uses unless local/config.json names another (a transcribe.cpp GGUF, shared with
 * acp-chat's other apps): Whisper large-v3-turbo, which detects English, Arabic or French by itself.
 */
export const SPEECH_MODEL = `${homedir()}/.local/share/acp-chat/models/whisper-large-v3-turbo-Q4_K_M.gguf`;

/**
 * The model for Arabic and English when it's here: Cohere Transcribe Arabic, faster and more accurate than
 * Whisper in both, but unable to tell which by itself: the language is picked (the panel's AR/EN choice) or
 * identified (SPEECH_IDENTIFY_MODEL). Without it, everything goes to SPEECH_MODEL.
 */
export const SPEECH_MANUAL_MODEL = `${homedir()}/.local/share/acp-chat/models/cohere-transcribe-arabic-07-2026-Q4_K_M.gguf`;

/** Tells Arabic from English for Auto (VoxLingua107, 27 MB); speech in neither goes to SPEECH_MODEL. */
export const SPEECH_IDENTIFY_MODEL = `${homedir()}/.local/share/acp-chat/models/lang-id-voxlingua107-ecapa-Q8_0.gguf`;

/** The languages offered to pick for dictation, beside Auto. */
export const DICTATION_LANGUAGES = ["ar", "en"];

/** The library's tools, as its server names them. */
export const SHAMELA_TOOLS = ["search", "read", "find_books", "list_categories"];

export const SHAMELA_INSTRUCTIONS = `Classical sources: you also have the shamela tools (search, read, find_books, list_categories), an offline copy of al-Maktaba al-Shamela: tafsir, hadith and their commentaries, qira'at and tajweed, Arabic language.
- For meaning, tafsir, occasions of revelation, readings (qira'at) and tajweed rules, look the verse up before explaining: search in Arabic as classical authors write it (the books are stored without diacritics, ة as ه, ى as ي), in the category التفسير (or التجويد والقراءات, كتب السنة, شروح الحديث), then read the most promising passages. Several short searches beat one long one.
- Cite what you use inline as [Title — Author, vol X p Y], exactly as the tools give it. Never cite a book, page or view you didn't read here.
- Quote the books exactly as the tools return them. Quran text still comes only from get_verses (the books' copies have no diacritics, and most follow Hafs).
- The books usually number verses by the Kufan count (Hafs's): find the verse they mean by its words, and give the user Qalun's number from your tools.
- For Qalun's reading of a word, search the qira'at books (التجويد والقراءات) for Nafi' and Qalun (نافع، قالون).
- Where scholars differ, give the views and who holds them.
- If the shamela tools fail, say you can't consult the books right now, and answer more cautiously.`;

export function loadConfig(root: string): Config {
  const file = `${root}local/config.json`;
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Config;
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`);
  }
}

/** The library's folder holds both files it needs: else a message saying what's missing. */
export function checkShamela(folder: string): string | null {
  const missing = ["bm25_shamela.db", "meta.db"].filter((file) => !existsSync(`${folder}/${file}`));
  return missing.length > 0 ? `${folder} has no ${missing.join(" or ")}` : null;
}

function shamelaServer(root: string, folder: string): ToolServer {
  return {
    name: "shamela",
    command: process.execPath,
    args: [`${root}app/shamela-tools.ts`],
    env: { SHAMELA_DATA: folder },
    tools: SHAMELA_TOOLS,
  };
}

export function companionSetup(root: string, config: Config): Setup {
  const toolServers: ToolServer[] = [
    { name: SERVER, command: process.execPath, args: [`${root}app/chat-tools.ts`], tools: TOOL_NAMES },
  ];
  if (config.shamela) toolServers.push(shamelaServer(root, config.shamela));
  return {
    instructions: config.shamela ? `${INSTRUCTIONS}\n\n${SHAMELA_INSTRUCTIONS}` : INSTRUCTIONS,
    toolServers,
  };
}
