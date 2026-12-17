// `node app/serve.ts` (or `pnpm start`, which builds first): hifz in your browser, from the checkout. The
// server (src/server/hifz.ts) on 127.0.0.1, its state in local/: the token, the chats, the agents' empty working
// folder, and local/config.json (the classical library: src/server/setup.ts). The agents are the adapters in
// node_modules, or on PATH (acp-chat's findBin).
//
//   --port 8787
//
// It prints the address to open once per browser (it carries a token, kept in local/token so the address
// stays the same from one start to the next); after that, http://127.0.0.1:8787/ is enough.

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { claude, codex, local as localModel, opencode } from "@sigmasd/acp-chat";
import { FIRST } from "../src/riwayat.ts";
import { startHifz, type Hifz } from "../src/server/hifz.ts";
import { checkoutTools } from "../src/server/setup.ts";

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
// each riwaya's mushaf, built by tools/build-data.ts (a riwaya whose package wasn't fetched isn't offered)
const quranFile = (id: string) => `${root}app/ui/public/quran/${id}.json`;
for (const needed of [`${page}/index.html`, quranFile(FIRST.id)]) {
  if (!existsSync(needed)) {
    console.error(`${needed} is missing: run \`pnpm start\`, which builds it first.`);
    process.exit(1);
  }
}

const local = `${root}local`;
mkdirSync(local, { recursive: true, mode: 0o700 });
const token = loadToken(`${local}/token`);

let hifz: Hifz;
try {
  hifz = await startHifz({
    page,
    data: local,
    configFile: `${local}/config.json`,
    mushafs: {
      quranFile: (riwaya) => quranFile(riwaya.id),
      ready: (riwaya) => existsSync(quranFile(riwaya.id)),
    },
    token,
    port,
    agents: () => [
      claude({ root }),
      codex({ root }),
      opencode({ root }),
      // llamatop on the user's other computers too, over Tailscale (shell/electron/agents.ts)
      localModel({ devices: true, seen: `${local}/devices.json` }),
    ],
    tools: checkoutTools(root),
    speech: true,
    // the books for the user's phone (shell/android/main.ts), on the tailnet
    shareLibrary: true,
  });
} catch (error) {
  const { code, message } = error as NodeJS.ErrnoException;
  console.error(
    code === "EADDRINUSE" ? `Can't listen on 127.0.0.1:${port}: ${message} (another --port?)` : message,
  );
  process.exit(1);
}
console.log(`Hifz: http://127.0.0.1:${port}/?token=${token}`);
console.log("(open it once per browser; Ctrl+C stops the server and the agents)");
console.log(hifz.describe());

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    hifz.close();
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
