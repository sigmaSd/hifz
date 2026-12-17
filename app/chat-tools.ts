// The companion's tools, served to the agent over MCP (stdio): the agent starts this script itself
// (src/server/setup.ts names it). They read the verified text of the riwaya the reader shows (HIFZ_QURAN, set
// by the server: built by tools/build-data.ts in the checkout, in the app's data folder otherwise), and
// nothing else.

import { readFileSync } from "node:fs";
import { serveTools } from "@sigmasd/acp-chat/tools";
import { SERVER, tools } from "../src/companion.ts";
import { Quran, type QuranData } from "../src/quran.ts";

const file = process.env.HIFZ_QURAN ?? new URL("./ui/public/quran/qalun.json", import.meta.url);
const quran = new Quran(JSON.parse(readFileSync(file, "utf8")) as QuranData);

serveTools({ name: SERVER }, tools(quran));
