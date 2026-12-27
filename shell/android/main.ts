// Hifz on Android, run by nodeapk (~/dev/nodeapk): Node runs this file on the phone (bundled by `vp pack` into
// dist/android/android.mjs), and the app shows the page it serves in a WebView, as the desktop app does in its
// window (shell/electron/main.ts).
//
// The nodeapk contract: listen on 127.0.0.1 and print one ready line, `nodeapk: <url>`; keep state in
// NODEAPK_DATA. The APK carries the mushafs (the King Fahd Complex's text and font for each riwaya, built into
// app/ui/dist by tools/build-data.ts); one it doesn't carry is fetched into NODEAPK_DATA, as the desktop app
// does: until then the shell shows the app's icon.
//
// What a phone can't do, it doesn't offer: no Claude, Codex or opencode (they're programs for a computer), no
// dictation (its engine is a native library), no classical library of its own (30 GB). One of the user's
// computers, over Tailscale, has them: its name is `computer` in config.json (NODEAPK_DATA), set from the page
// (POST /android/companion), and the companion starts afresh when it changes. There, llamatop's models (port
// 9931), and Claude, Codex and opencode through acp-chat's gateway (9932, in Llama Chat): the companion's tools
// still run here, the gateway handing the agent's calls back. The classical library is read from Hifz there,
// while it's open (9933, src/server/hifz.ts shareLibrary), or from another computer: `books` in config.json
// (POST /android/books).

import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { local, type AgentSpec } from "@sigmasd/acp-chat";
import { dataFolder } from "../../src/data.ts";
import { RECITERS } from "../../src/recitation.ts";
import { startHifz } from "../../src/server/hifz.ts";
import { loadConfig, riwayaIn } from "../../src/server/setup.ts";
import { steadyPort } from "../../src/server/port.ts";
import { GATEWAY_PORT, LIBRARY_PORT, LLAMATOP_PORT } from "../../src/server/site.ts";

// the project's root, as on the desktop: this file runs as dist/android/android.mjs
const APP_DIR = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPTS = join(APP_DIR, "dist", "android");
const data = process.env.NODEAPK_DATA;
if (!data) {
  console.error("NODEAPK_DATA is not set: this entry is meant to be started by the nodeapk shell");
  process.exit(1);
}
mkdirSync(data, { recursive: true });
const configFile = join(data, "config.json");

// The nodeapk shell's own calls (its preload): busy keeps the app running in the background, a notification
// saying so, until the function it returns is called (package.json's "background" permission); share hands a text
// to the app the reader chooses.
declare global {
  var nodeapk: { busy?: (text: string) => () => void; share?: (text: string) => Promise<void> } | undefined;
}
// what the notification says while the companion answers, in the phone's language (LANG, from the shell)
const ANSWERING: Record<string, string> = {
  ar: "يكتب الجواب…",
  fr: "Rédige une réponse…",
  en: "Writing an answer…",
};
// and while the player recites
const RECITING: Record<string, string> = {
  ar: "التلاوة مستمرة…",
  fr: "Récitation en cours…",
  en: "Reciting…",
};
const language = (process.env.LANG ?? "").slice(0, 2);
const answeringText = ANSWERING[language] ?? ANSWERING.en!;
const recitingText = RECITING[language] ?? RECITING.en!;
/** Lets the app go once the recitation is over; undefined while there's none. */
let recited: (() => void) | undefined;

const page = join(APP_DIR, "app", "ui", "dist");
const mushaf = dataFolder(data, join(APP_DIR, "data", "tanzil"), page);
const riwaya = riwayaIn(loadConfig(configFile));
if (!mushaf.ready(riwaya)) {
  try {
    await mushaf.prepare(riwaya, console.log);
  } catch (error) {
    // the shell shows this, with the exit code
    console.error(`The mushaf couldn't be fetched (are you online?): ${(error as Error).message}`);
    process.exit(1);
  }
}

/** The config as it is now: empty when there's none yet, or it can't be read. */
function config(): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(configFile, "utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}
/** One of the user's computers ("http://pc") as the config names it. */
const named = (key: "computer" | "books"): string | null => {
  const at = config()[key];
  return typeof at === "string" && at ? at : null;
};
/** The computer the companion is on, and the library unless `books` names another. */
const computer = () => named("computer");
const books = () => named("books");
/** The config written again with this in it (undefined: taken out); the companion starts afresh on it. */
const change = (what: { computer?: string; books?: string | undefined }) =>
  writeFileSync(configFile, `${JSON.stringify({ ...config(), ...what }, null, 2)}\n`);

const node = process.execPath;
/** An OpenAI-style server on the computer, as an agent of its own (acp-chat's local agent, pointed there). */
const over = (id: string, label: string, url: string): AgentSpec => ({
  ...local({ adapter: join(SCRIPTS, "local-agent.mjs"), node, url, discover: false }),
  id,
  label,
});
const agents = (): AgentSpec[] => {
  const at = computer();
  if (!at) return [];
  return [
    over("gateway", "Claude · Codex · opencode", `${at}:${GATEWAY_PORT}/v1`),
    over("local", "llamatop", `${at}:${LLAMATOP_PORT}/v1`),
  ];
};

const token = randomBytes(24).toString("hex");
const hifz = await startHifz({
  page,
  more: mushaf.web,
  data,
  configFile,
  mushafs: mushaf,
  token,
  // the same each launch: the page's storage (the page read, the study's progress…) belongs to its address
  port: await steadyPort(join(data, "port")),
  agents,
  tools: (script) => ({
    command: node,
    args: [join(SCRIPTS, `${script}.mjs`)],
  }),
  speech: false,
  // no library here: the computer's, when Hifz is open there
  remoteLibrary: () => {
    const at = books() ?? computer();
    return at ? `${at}:${LIBRARY_PORT}` : null;
  },
  // a recitation's timings, fetched the first time the player needs them, as on the desktop
  async prepare(path) {
    const reciter = RECITERS.find((r) => path === `/recitations/${r.id}.json`);
    if (reciter && !(await mushaf.timings(reciter))) console.error(`${reciter.id}: timings not fetched`);
  },
  // the phone freezes the app seconds after it leaves the screen (MIUI), and the answer with it: kept
  // running, with a notification, while the companion writes
  answering: () => globalThis.nodeapk?.busy?.(answeringText),
  android: {
    computer,
    // the books' own computer kept, unless it's this one
    setComputer: (url) =>
      change({ computer: url, books: books() === url ? undefined : (books() ?? undefined) }),
    books,
    setBooks: (url) => change({ books: url ?? undefined }),
    // the same for a recitation: it goes on with the screen off
    reciting: (on) => {
      if (on) recited ??= globalThis.nodeapk?.busy?.(recitingText);
      else {
        recited?.();
        recited = undefined;
      }
    },
    ...(globalThis.nodeapk?.share ? { share: globalThis.nodeapk.share } : {}),
  },
});
console.log(hifz.describe());
console.log(`nodeapk: http://127.0.0.1:${hifz.port}/?token=${token}`);

process.on("SIGTERM", () => {
  hifz.close();
  process.exit(0);
});
