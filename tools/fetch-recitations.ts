// `node tools/fetch-recitations.ts [--if-missing]`: the recitations the player offers, their verse timings
// fetched from mp3quran.net and checked against the mushaf, into app/ui/public/recitations/ (generated, not
// committed). The audio itself streams from mp3quran's CDN when played: one file per sura, and the player
// plays a verse by seeking to its timing (src/recitation.ts).
//
// Why these three: mp3quran.net is the one source found (December 2026) with Qalun 'an Nafi' recordings by
// known reciters and per-verse timings in Qalun's own numbering, checked against the mushaf (src/data.ts
// fetchTimings).
//
//   --if-missing   do nothing when every reciter's file is already there (what `pnpm start` runs)

import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fetchTimings } from "../src/data.ts";
import { RECITERS } from "../src/recitation.ts";
import type { QuranData } from "../src/quran.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = `${root}app/ui/public/recitations`;
const file = (id: string) => `${out}/${id}.json`;

const ifMissing = process.argv.includes("--if-missing");
if (ifMissing && RECITERS.every((r) => existsSync(file(r.id)))) process.exit(0);
// at start (--if-missing), no connection only means no player yet: said, not fatal
process.on("uncaughtException", (error) => {
  console.error(
    `Recitations not fetched: ${error.message}${ifMissing ? " (the player needs them; run pnpm recitations)" : ""}`,
  );
  process.exit(ifMissing ? 0 : 1);
});

const quran = JSON.parse(readFileSync(`${root}app/ui/public/quran/quran.json`, "utf8")) as QuranData;
mkdirSync(out, { recursive: true });
for (const reciter of RECITERS) {
  const timings = await fetchTimings(quran, reciter);
  writeFileSync(file(reciter.id), JSON.stringify(timings));
  console.log(
    `${reciter.id}: 114 suras, ${timings.suras.reduce((n, s) => n + s.length / 2, 0)} verses timed`,
  );
}
