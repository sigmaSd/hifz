// `node tools/fetch-recitations.ts [--if-missing]`: the recitations the player offers, their verse timings
// fetched from mp3quran.net and checked against the mushaf, into app/ui/public/recitations/ (generated, and
// committed: the apps carry them). The audio itself streams from mp3quran's CDN when played: one file per sura, and the player
// plays a verse by seeking to its timing (src/recitation.ts).
//
// Each riwaya's reciters are in src/riwayat.ts; their timings are checked against that riwaya's mushaf
// (src/data.ts fetchTimings), whose text must be built first (tools/build-data.ts): a riwaya whose isn't is
// left out.
//
//   --if-missing   do nothing when every reciter's file is already there (what `pnpm start` runs)

import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fetchTimings } from "../src/data.ts";
import { RECITERS } from "../src/recitation.ts";
import type { QuranData } from "../src/quran.ts";
import { RIWAYAT } from "../src/riwayat.ts";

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

mkdirSync(out, { recursive: true });
for (const riwaya of RIWAYAT) {
  const text = `${root}app/ui/public/quran/${riwaya.id}.json`;
  if (!existsSync(text)) {
    console.warn(
      `${riwaya.name.en}: its mushaf isn't built (node tools/build-data.ts): its reciters left out`,
    );
    continue;
  }
  const quran = JSON.parse(readFileSync(text, "utf8")) as QuranData;
  for (const reciter of riwaya.reciters) {
    if (ifMissing && existsSync(file(reciter.id))) continue;
    const timings = await fetchTimings(quran, reciter);
    writeFileSync(file(reciter.id), JSON.stringify(timings));
    console.log(
      `${reciter.id}: 114 suras, ${timings.suras.reduce((n, s) => n + s.length / 2, 0)} verses timed`,
    );
  }
}
