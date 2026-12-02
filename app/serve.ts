// `node app/serve.ts` (or `pnpm start`, which builds first): hifz in your browser. A local server on
// 127.0.0.1 that serves the page (app/ui/dist) and the companion's routes: the companion is Claude, Codex or
// opencode, run here through acp-chat on your own subscriptions, limited to the tools of app/chat-tools.ts,
// and every chat is saved as it goes (local/chats). With the classical library configured (local/config.json,
// see src/server/setup.ts), it can read tafsir too. Who may use it: src/server/site.ts.
//
//   --port 8787
//
// It prints the address to open once per browser (it carries a token, kept in local/token so the address
// stays the same from one start to the next); after that, http://127.0.0.1:8787/ is enough.

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, watchFile, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { chatServer, claude, codex, opencode, speech, type ChatServer } from "@sigmasd/acp-chat";
import {
  checkShamela,
  companionSetup,
  loadConfig,
  DICTATION_LANGUAGES,
  SPEECH_IDENTIFY_MODEL,
  SPEECH_MODEL,
} from "../src/server/setup.ts";
import { serve } from "../src/server/node-http.ts";
import { site } from "../src/server/site.ts";
import { libraryReader, type Library } from "../src/library.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
let port = 8787;
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index++) {
  const [flag, inline] = argv[index].split("=", 2);
  const value = inline ?? argv[++index];
  if (flag === "--port" && value && Number.isInteger(Number(value))) port = Number(value);
  else {
    console.error("usage: node app/serve.ts [--port 8787]");
    process.exit(1);
  }
}

const page = `${root}app/ui/dist`;
for (const needed of [`${page}/index.html`, `${root}app/ui/public/quran/quran.json`]) {
  if (!existsSync(needed)) {
    console.error(`${needed} is missing: run \`pnpm start\`, which builds it first.`);
    process.exit(1);
  }
}

const local = `${root}local`;
mkdirSync(local, { recursive: true, mode: 0o700 });
const token = loadToken(`${local}/token`);
// The agents' working folder: empty, so there's nothing there for them to read.
const work = `${local}/agent`;
mkdirSync(work, { recursive: true });

// The companion: hifz's Quran tools, and the classical library if local/config.json says where it is
// (src/server/setup.ts). Made afresh whenever what it's made from changes (the config, the Quran data the
// tools read): the agents are stopped and the next message starts new ones, so nothing runs on old settings
// or an old text. (Code changes restart the whole server: `pnpm start` runs it in watch mode.)
type Companion = {
  chat: ChatServer;
  library: string | undefined;
  /** The library to read in the page (opened read-only here too): its books, and the passages cited. */
  books: Library | null;
  speech: string | null;
  close(): void;
};

function companion(): Companion {
  const config = loadConfig(root);
  const missing = config.shamela ? checkShamela(config.shamela) : null;
  if (missing)
    throw new Error(`classical library: ${missing}. Fix local/config.json, or remove "shamela" from it`);
  // dictation (the panel's microphone), when the speech model is here: transcribe.cpp runs it on this computer,
  // in Arabic or English: picked next to the microphone, or identified when it's Auto
  const here = (file: string) => (existsSync(file) ? file : null);
  const dictation = here(config.speech ?? SPEECH_MODEL);
  const identify = here(SPEECH_IDENTIFY_MODEL);
  const log = (line: string) => {
    if (process.env.HIFZ_DEBUG) console.error(line);
  };
  const chat = chatServer({
    agents: [claude({ root }), codex({ root }), opencode({ root })],
    cwd: work,
    setup: companionSetup(root, config),
    ...(dictation
      ? {
          transcribe: speech({
            languageModels: Object.fromEntries(DICTATION_LANGUAGES.map((language) => [language, dictation])),
            ...(identify ? { identify } : {}),
            log,
          }),
          dictationLanguages: DICTATION_LANGUAGES,
        }
      : {}),
    // every chat saved as it goes, to reopen and go on with (the History in the panel)
    store: `${local}/chats`,
    log: (line) => {
      if (process.env.HIFZ_DEBUG) console.error(line);
    },
  });
  const databases = config.shamela
    ? [
        new DatabaseSync(`${config.shamela}/bm25_shamela.db`, { readOnly: true }),
        new DatabaseSync(`${config.shamela}/meta.db`, { readOnly: true }),
      ]
    : [];
  return {
    chat,
    library: config.shamela,
    books: databases.length === 2 ? libraryReader(databases[0], databases[1]) : null,
    speech: dictation,
    close() {
      chat.close();
      for (const database of databases) database.close();
    },
  };
}

const describe = (c: Companion) =>
  [
    c.library ? `Classical library: ${c.library}` : "No classical library (local/config.json)",
    c.speech ? `Dictation: ${c.speech}` : `No dictation (no speech model at ${SPEECH_MODEL})`,
  ].join("\n");

let current: Companion;
try {
  current = companion();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

for (const [file, what] of [
  [`${local}/config.json`, "local/config.json"],
  [`${root}app/ui/public/quran/quran.json`, "the Quran data"],
] as const) {
  // polled: it notices a file that appears, is replaced or goes, as editors and the build do
  watchFile(file, { interval: 1500 }, (now, before) => {
    if (now.mtimeMs === before.mtimeMs && now.size === before.size) return;
    try {
      const fresh = companion();
      const old = current;
      current = fresh;
      old.close();
      console.log(`${what} changed: the companion starts afresh. ${describe(fresh)}`);
    } catch (error) {
      console.error(`${what} changed, but the companion keeps its setup: ${(error as Error).message}`);
    }
  });
}

const handler = site({
  folder: page,
  token,
  port,
  chat: (request) => current.chat.handle(request),
  library: () => current.books,
});

try {
  await serve(handler, "127.0.0.1", port);
} catch (error) {
  console.error(`Can't listen on 127.0.0.1:${port}: ${(error as Error).message} (another --port?)`);
  current.close();
  process.exit(1);
}
console.log(`Hifz: http://127.0.0.1:${port}/?token=${token}`);
console.log("(open it once per browser; Ctrl+C stops the server and the agents)");
console.log(describe(current));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    current.close();
    process.exit(0);
  });
}

function loadToken(file: string): string {
  try {
    const saved = readFileSync(file, "utf8").trim();
    if (/^[0-9a-f]{32,}$/.test(saved)) return saved;
  } catch {
    // first start
  }
  const fresh = randomBytes(24).toString("hex");
  writeFileSync(file, `${fresh}\n`, { mode: 0o600 });
  return fresh;
}
