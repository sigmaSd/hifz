// `node tools/fetch-recitations.ts [--if-missing]`: the recitations the player offers, their verse timings
// fetched from mp3quran.net and checked against the mushaf, into app/ui/public/recitations/ (generated, not
// committed). The audio itself streams from mp3quran's CDN when played: one file per sura, and the player
// plays a verse by seeking to its timing (src/recitation.ts).
//
// Why these three: mp3quran.net is the one source found (December 2026) with Qalun 'an Nafi' recordings by
// known reciters and per-verse timings in Qalun's own numbering. For each, every sura's timed verses must be
// exactly the mushaf's (6,214 in the Madinan count): a recording timed by Hafs's numbering is refused.
// mp3quran's terms: "we allow any visitor or developer to copy any material or use any link"
// (https://www.mp3quran.net/eng/privacy, "Copyrights").
//
//   --if-missing   do nothing when every reciter's file is already there (what `pnpm start` runs)

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { RECITERS, type Timings } from "../src/recitation.ts";
import type { QuranData } from "../src/quran.ts";

const root = new URL("../", import.meta.url).pathname;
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

type Timing = { ayah: number; start_time: number; end_time: number };

for (const reciter of RECITERS) {
  const suras: number[][] = [];
  for (let sura = 1; sura <= 114; sura++) {
    const url = `https://www.mp3quran.net/api/v3/ayat_timing?surah=${sura}&read=${reciter.read}`;
    let rows: Timing[] | null = null;
    for (let attempt = 0; attempt < 3 && !rows; attempt++) {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${response.status}`);
        rows = (await response.json()) as Timing[];
      } catch (error) {
        if (attempt === 2) throw new Error(`${reciter.id} sura ${sura}: ${(error as Error).message}`);
        await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
    // verses 1…n, in order, exactly the mushaf's count (some lists open with a 0 entry: the basmala)
    const verses = rows!.filter((row) => row.ayah > 0).sort((a, b) => a.ayah - b.ayah);
    const expected = quran.suras[sura - 1].ayas;
    if (verses.length !== expected || verses.some((row, k) => row.ayah !== k + 1))
      throw new Error(
        `${reciter.id} sura ${sura}: ${verses.length} timed verses, the mushaf has ${expected}`,
      );
    suras.push(verses.flatMap((row) => [row.start_time, row.end_time]));
  }
  const timings: Timings = { id: reciter.id, read: reciter.read, suras };
  writeFileSync(file(reciter.id), JSON.stringify(timings));
  console.log(`${reciter.id}: 114 suras, ${suras.reduce((n, s) => n + s.length / 2, 0)} verses timed`);
}
