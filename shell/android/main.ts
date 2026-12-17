// Hifz on Android, run by nodeapk (~/dev/nodeapk): Node runs this file on the phone (bundled by `vp pack` into
// dist/app/android.mjs), and the app shows the page it serves in a WebView, as the desktop app does in its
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
// while it's open (9933, src/server/hifz.ts shareLibrary).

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

// the project's root, as on the desktop: this file runs as dist/app/android.mjs
const APP_DIR = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPTS = join(APP_DIR, "dist", "app");
const data = process.env.NODEAPK_DATA;
if (!data) {
  console.error("NODEAPK_DATA is not set: this entry is meant to be started by the nodeapk shell");
  process.exit(1);
}
mkdirSync(data, { recursive: true });
const configFile = join(data, "config.json");

// The nodeapk shell's own calls (its preload): busy keeps the app running in the background, a notification
// saying so, until the function it returns is called (package.json's "background" permission).
declare global {
  var nodeapk: { busy?: (text: string) => () => void } | undefined;
}
// what the notification says while the companion answers, in the phone's language (LANG, from the shell)
const ANSWERING: Record<string, string> = {
  ar: "يكتب الجواب…",
  fr: "Rédige une réponse…",
  en: "Writing an answer…",
};
const answeringText = ANSWERING[(process.env.LANG ?? "").slice(0, 2)] ?? ANSWERING.en!;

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

/** The computer the companion and the library are on ("http://pc"), from config.json. */
function computer(): string | null {
  try {
    const at = (JSON.parse(readFileSync(configFile, "utf8")) as { computer?: unknown }).computer;
    return typeof at === "string" && at ? at : null;
  } catch {
    return null;
  }
}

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
    const at = computer();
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
    setComputer: (url) => {
      let config: Record<string, unknown> = {};
      try {
        config = JSON.parse(readFileSync(configFile, "utf8")) as Record<string, unknown>;
      } catch {
        // none yet
      }
      writeFileSync(configFile, `${JSON.stringify({ ...config, computer: url }, null, 2)}\n`);
    },
  },
});
console.log(hifz.describe());
console.log(`nodeapk: http://127.0.0.1:${hifz.port}/?token=${token}`);

process.on("SIGTERM", () => {
  hifz.close();
  process.exit(0);
});
