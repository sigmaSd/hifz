// The companion's tools, served to the agent over MCP (stdio): the agent starts this script itself
// (app/serve.ts names it). They read the verified text built by tools/build-data.ts, and nothing else.

import { readFileSync } from "node:fs";
import { serveTools } from "@sigmasd/acp-chat/tools";
import { SERVER, tools } from "../src/companion.ts";
import { Quran, type QuranData } from "../src/quran.ts";

const file = new URL("./ui/public/quran/quran.json", import.meta.url);
const quran = new Quran(JSON.parse(readFileSync(file, "utf8")) as QuranData);

serveTools({ name: SERVER }, tools(quran));
