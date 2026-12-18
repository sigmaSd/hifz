// `node tools/eval-recite.ts`: how well a recited verse is found (the place picker's microphone,
// app/ui/picker.ts), on real recitations. Verses are drawn from each Qalun reciter's recording (src/riwayat.ts),
// cut from the verse's start at growing lengths, written down by the speech model the app uses
// (acp-chat's engine) and given to src/recite.ts; each verse ends found (the right one), wrong, or not yet
// told apart. So a change to the matcher or the speech model shows up as numbers.
//
//   --verses N    per reciter (10)
//   --model FILE  the speech model (the app's: ~/.local/share/acp-chat/models/cohere-transcribe-2.0-Q4_K_M.gguf)
//
// The sura files and timings are kept in local/eval-recite/ (each file is fetched once); the results go there
// too, each verse with what was heard. Needs ffmpeg.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { speech } from "@sigmasd/acp-chat";
import { fetchTimings } from "../src/data.ts";
import { Quran, type QuranData } from "../src/quran.ts";
import { Recitation } from "../src/recite.ts";
import { audioUrl, RECITERS, verseSpan, type Timings } from "../src/recitation.ts";

const { values } = parseArgs({
  options: {
    verses: { type: "string", default: "10" },
    model: {
      type: "string",
      default: `${homedir()}/.local/share/acp-chat/models/cohere-transcribe-2.0-Q4_K_M.gguf`,
    },
  },
});
const root = fileURLToPath(new URL("../", import.meta.url));
const dir = `${root}local/eval-recite`;
mkdirSync(dir, { recursive: true });
const data = JSON.parse(readFileSync(`${root}app/ui/public/quran/qalun.json`, "utf8")) as QuranData;
const quran = new Quran(data);
const recitation = new Recitation(quran);
const transcribe = speech({ languageModels: { ar: values.model }, language: "ar", log: () => {} });
/** Seconds of recitation tried, in turn, until one verse is left. */
const LENGTHS = [3, 5, 7, 10, 14];

// the same verses every run (a small fixed generator), so two runs compare
let seed = 11;
const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

type Result = { reciter: string; verse: string; found: string | null; seconds: number; heard: string };
const results: Result[] = [];
for (const reciter of RECITERS.filter((r) => r.riwaya === data.riwaya)) {
  const timingsFile = `${dir}/${reciter.id}.json`;
  if (!existsSync(timingsFile)) writeFileSync(timingsFile, JSON.stringify(await fetchTimings(data, reciter)));
  const timings = JSON.parse(readFileSync(timingsFile, "utf8")) as Timings;
  for (let n = 0; n < Number(values.verses); n++) {
    const { sura, aya } = quran.ref(Math.floor(random() * quran.verseCount));
    const mp3 = `${dir}/${reciter.id}-${String(sura).padStart(3, "0")}.mp3`;
    if (!existsSync(mp3)) execFileSync("curl", ["-sfL", "-o", mp3, audioUrl(reciter, sura)]);
    const { start } = verseSpan(timings, sura, aya);
    const result: Result = {
      reciter: reciter.id,
      verse: `${sura}:${aya}`,
      found: null,
      seconds: 0,
      heard: "",
    };
    for (const seconds of LENGTHS) {
      const wav = execFileSync("ffmpeg", [
        ...["-v", "error", "-ss", String(start), "-t", String(seconds), "-i", mp3],
        ...["-ac", "1", "-ar", "16000", "-f", "wav", "-"],
      ]);
      result.heard = await transcribe(new Uint8Array(wav), "audio/wav", { language: "ar" });
      result.seconds = seconds;
      const { one } = recitation.heard(result.heard);
      if (one) {
        result.found = `${one.sura}:${one.aya}`;
        break;
      }
    }
    results.push(result);
    const verdict = result.found === result.verse ? "found" : result.found ? "WRONG" : "not yet";
    console.log(
      `${reciter.id} ${result.verse}: ${verdict}${result.found ? ` after ${result.seconds} s` : ""}`,
    );
  }
}
transcribe.close();
writeFileSync(
  `${dir}/${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  JSON.stringify(results, null, 1),
);

const found = results.filter((r) => r.found === r.verse);
const wrong = results.filter((r) => r.found && r.found !== r.verse);
const bySeconds = Object.fromEntries(
  LENGTHS.map((s) => [`${s} s`, found.filter((r) => r.seconds === s).length]),
);
console.log({
  verses: results.length,
  found: found.length,
  wrong: wrong.length,
  notYet: results.length - found.length - wrong.length,
  foundAfter: bySeconds,
});
