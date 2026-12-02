// The classical library's tools (src/shamela.ts), served to the agent over MCP (stdio): the agent starts this
// script itself when local/config.json names the library's folder (src/server/setup.ts). Read-only.

import { DatabaseSync } from "node:sqlite";
import { serveTools } from "@sigmasd/acp-chat/tools";
import { shamelaTools } from "../src/shamela.ts";

const folder = process.env.SHAMELA_DATA;
if (!folder) {
  console.error("SHAMELA_DATA: the folder with bm25_shamela.db and meta.db");
  process.exit(1);
}
const fts = new DatabaseSync(`${folder}/bm25_shamela.db`, { readOnly: true });
const meta = new DatabaseSync(`${folder}/meta.db`, { readOnly: true });

serveTools({ name: "shamela" }, shamelaTools(fts, meta));
