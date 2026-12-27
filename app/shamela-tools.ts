// The classical library's tools (src/shamela.ts), served to the agent over MCP (stdio): the agent starts this
// script itself when local/config.json names the library's folder (src/server/setup.ts). Read-only.
//
// In the Android app there's no library here: SHAMELA_REMOTE is Hifz on the user's computer, over Tailscale
// (src/server/hifz.ts shareLibrary), which lists the same tools and runs each call.

import { DatabaseSync } from "node:sqlite";
import { serveTools, type Tool } from "@sigmasd/acp-chat/tools";
import { SHAMELA_DEFINITIONS, shamelaTools } from "../src/shamela.ts";

const folder = process.env.SHAMELA_DATA;
const remote = process.env.SHAMELA_REMOTE;
if (folder) {
  const fts = new DatabaseSync(`${folder}/bm25_shamela.db`, { readOnly: true });
  const meta = new DatabaseSync(`${folder}/meta.db`, { readOnly: true });
  serveTools({ name: "shamela" }, shamelaTools(fts, meta));
} else if (remote) {
  serveTools({ name: "shamela" }, await remoteTools(remote));
} else {
  console.error(
    "SHAMELA_DATA: the folder with bm25_shamela.db and meta.db (or SHAMELA_REMOTE: Hifz's address)",
  );
  process.exit(1);
}

const NO_BOOKS =
  "Hifz is open on that computer, but has no classical library there. The user can choose the computer that has " +
  "the books at the top of the companion (Books), or download the library in Hifz on that one.";

/** Whether Hifz answers at `address`, without a library: not the same as out of reach, where waiting helps. */
const hasNone = (address: string): Promise<boolean> =>
  fetch(`${address}/tools`, { signal: AbortSignal.timeout(5000) }).then(
    (answer) => answer.status === 503,
    () => false,
  );

/**
 * The tools of Hifz at `address`, each call run there. Out of reach as the chat starts (the computer asleep, Hifz
 * closed there), they're listed as this version has them: a call works as soon as it's back.
 */
async function remoteTools(address: string): Promise<Tool[]> {
  let listed = SHAMELA_DEFINITIONS;
  try {
    const answer = await fetch(`${address}/tools`, { signal: AbortSignal.timeout(5000) });
    if (!answer.ok) throw new Error(`${answer.status}`);
    listed = (await answer.json()) as Omit<Tool, "run">[];
  } catch (error) {
    console.error(`The library at ${address} is out of reach for now (${(error as Error).message})`);
  }
  return listed.map((tool) => ({
    ...tool,
    async run(args) {
      const answer = await fetch(`${address}/tools/${tool.name}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(60000),
      }).catch(() => null);
      if (!answer?.ok)
        throw new Error(
          (await hasNone(address)) ? NO_BOOKS : "The computer's library is out of reach right now.",
        );
      const { text, error } = (await answer.json()) as { text?: string; error?: string };
      if (error !== undefined) throw new Error(error);
      return text ?? "";
    },
  }));
}
