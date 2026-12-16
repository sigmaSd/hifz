// Hifz on Android, run by nodeapk (~/dev/nodeapk): Node runs this file on the phone (bundled by `vp pack` into
// dist/app/android.mjs), and the app shows the page it serves in a WebView, as the desktop app does in its
// window (shell/electron/main.ts).
//
// The nodeapk contract: listen on 127.0.0.1 and print one ready line, `nodeapk: <url>`; keep state in
// NODEAPK_DATA. The first launch fetches the mushaf (the King Fahd Complex's text and font, 2.9 MB) into it,
// as the desktop app does: until then the shell shows the app's icon.
//
// What a phone can't do, it doesn't offer: no Claude, Codex or opencode (they're programs for a computer), no
// dictation (its engine is a native library), no classical library (6.9 GB). The companion is a model served by
// llamatop on one of the user's computers, over Tailscale: its address is `companion` in config.json
// (NODEAPK_DATA), set from the page (POST /android/companion), and the companion starts afresh when it changes.

import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { local, type AgentSpec } from "@sigmasd/acp-chat";
import { dataFolder } from "../../src/data.ts";
import { RECITERS } from "../../src/recitation.ts";
import { startHifz } from "../../src/server/hifz.ts";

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

const mushaf = dataFolder(data, join(APP_DIR, "data", "tanzil"));
if (!mushaf.ready()) {
  try {
    await mushaf.prepare(console.log);
  } catch (error) {
    // the shell shows this, with the exit code
    console.error(`The mushaf couldn't be fetched (are you online?): ${(error as Error).message}`);
    process.exit(1);
  }
}

/** The companion's server, from config.json: llamatop's gateway on one of the user's computers. */
function companionUrl(): string | null {
  try {
    const url = (JSON.parse(readFileSync(configFile, "utf8")) as { companion?: unknown }).companion;
    return typeof url === "string" && url ? url : null;
  } catch {
    return null;
  }
}

const node = process.execPath;
const agents = (): AgentSpec[] => {
  const url = companionUrl();
  return url ? [local({ adapter: join(SCRIPTS, "local-agent.mjs"), node, url, discover: false })] : [];
};

const token = randomBytes(24).toString("hex");
const hifz = await startHifz({
  page: join(APP_DIR, "app", "ui", "dist"),
  more: mushaf.web,
  data,
  configFile,
  quranFile: mushaf.quranFile,
  token,
  port: 0,
  agents,
  tools: (script) => ({
    command: node,
    args: [join(SCRIPTS, `${script}.mjs`)],
    env: { HIFZ_QURAN: mushaf.quranFile },
  }),
  speech: false,
  // a recitation's timings, fetched the first time the player needs them, as on the desktop
  async prepare(path) {
    const reciter = RECITERS.find((r) => path === `/recitations/${r.id}.json`);
    if (reciter && !(await mushaf.timings(reciter))) console.error(`${reciter.id}: timings not fetched`);
  },
  android: {
    companion: companionUrl,
    setCompanion: (url) => {
      let config: Record<string, unknown> = {};
      try {
        config = JSON.parse(readFileSync(configFile, "utf8")) as Record<string, unknown>;
      } catch {
        // none yet
      }
      writeFileSync(configFile, `${JSON.stringify({ ...config, companion: url }, null, 2)}\n`);
    },
  },
});
console.log(hifz.describe());
console.log(`nodeapk: http://127.0.0.1:${hifz.port}/?token=${token}`);

process.on("SIGTERM", () => {
  hifz.close();
  process.exit(0);
});
