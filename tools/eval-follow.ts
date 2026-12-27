// `node tools/eval-follow.ts`: how well the mushaf follows someone reciting (app/ui/reciter.ts), on real
// recitations played to it as if live: the last seconds are written down by the speech model again and again,
// each answer arriving when the model is done, and src/follow.ts says the verse, compared with the recording's
// timings. Some are cut to be as people recite when they memorize: a verse twice, a silence, back a few verses,
// on to another sura. What the model writes is kept, so a change to the follower alone is measured at once.
//
//   --window S   seconds written down each time; "live", as the page does: from 5 to 10 (live)
//   --every S    seconds between two (1)
//   --noise      with noise, as in a room
//   --tempo N    that many times faster (1)
//   --only TEXT  the recitations whose name has it
//   --each       each move of the place, too
//   --model FILE the speech model, as in tools/eval-recite.ts (nano, the small one)
//   --took MS    how long the model takes, instead of what it took here (when several run at once)
//
// Kept in local/eval-follow/. Needs ffmpeg.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { speech } from "@sigmasd/acp-chat";
import { fetchTimings } from "../src/data.ts";
import { Follower } from "../src/follow.ts";
import { Quran, type QuranData } from "../src/quran.ts";
import { audioUrl, RECITERS, verseSpan, type Timings } from "../src/recitation.ts";

const { values } = parseArgs({
  options: {
    window: { type: "string", default: "live" },
    every: { type: "string", default: "1" },
    noise: { type: "boolean", default: false },
    tempo: { type: "string", default: "1" },
    only: { type: "string", default: "" },
    each: { type: "boolean", default: false },
    took: { type: "string" },
    model: {
      type: "string",
      default: `${homedir()}/.local/share/acp-chat/models/cohere-transcribe-2.0-Q4_K_M.gguf`,
    },
  },
});
const root = fileURLToPath(new URL("../", import.meta.url));
const dir = `${root}local/eval-follow`;
mkdirSync(dir, { recursive: true });
const RATE = 16000;
if (values.model === "nano")
  values.model = `${homedir()}/.local/share/acp-chat/models/cohere-transcribe-2.0-nano-Q4_K_M.gguf`;
const nano = values.model.includes("nano");

/** The recitations: a reciter, a sura, and what's recited of it, in turn: verses `a` to `b`, or a silence. */
type Piece = { sura: number; a: number; b: number } | { silence: number };
const CASES: { name: string; reciter: number; start: [number, number]; pieces: Piece[] }[] = [
  { name: "straight: al-Mulk", reciter: 0, start: [67, 1], pieces: [{ sura: 67, a: 1, b: 9 }] },
  { name: "straight: Ya-Sin", reciter: 1, start: [36, 1], pieces: [{ sura: 36, a: 1, b: 15 }] },
  { name: "straight: Maryam", reciter: 2, start: [19, 1], pieces: [{ sura: 19, a: 1, b: 12 }] },
  { name: "refrain: ar-Rahman", reciter: 1, start: [55, 1], pieces: [{ sura: 55, a: 10, b: 32 }] },
  {
    name: "repeats: an-Naba",
    reciter: 0,
    start: [78, 1],
    pieces: [
      { sura: 78, a: 1, b: 5 },
      { sura: 78, a: 5, b: 5 },
      { silence: 5 },
      { sura: 78, a: 3, b: 9 },
      { silence: 3 },
      { sura: 78, a: 9, b: 9 },
      { sura: 78, a: 9, b: 14 },
    ],
  },
  {
    name: "elsewhere: Ya-Sin, al-Mulk",
    reciter: 1,
    start: [36, 1],
    pieces: [{ sura: 36, a: 20, b: 26 }, { silence: 2 }, { sura: 67, a: 5, b: 11 }],
  },
  {
    name: "next sura: al-Ikhlas on",
    reciter: 0,
    start: [112, 1],
    pieces: [
      { sura: 112, a: 1, b: 4 },
      { sura: 113, a: 0, b: 5 },
      { sura: 114, a: 0, b: 6 },
    ],
  },
];

const qurans = new Map<string, Quran>();
const quranOf = (riwaya: string) => {
  if (!qurans.has(riwaya))
    qurans.set(
      riwaya,
      new Quran(JSON.parse(readFileSync(`${root}app/ui/public/quran/${riwaya}.json`, "utf8")) as QuranData),
    );
  return qurans.get(riwaya)!;
};
const reciters = RECITERS.filter((r) => r.riwaya === "qalun");
const transcribe = speech({ languageModels: { ar: values.model }, language: "ar", log: () => {} });
type Kept = Record<string, { text: string; ms: number }>;

const wav = (pcm: Int16Array): Uint8Array => {
  const out = Buffer.alloc(44 + pcm.byteLength);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + pcm.byteLength, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(pcm.byteLength, 40);
  Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).copy(out, 44);
  return out;
};

for (const [number, one] of CASES.entries()) {
  if (!one.name.includes(values.only)) continue;
  const reciter = reciters[one.reciter];
  // a file each, so that several can be measured at once (--only)
  const heardFile = `${dir}/heard-${number}${nano ? "-nano" : ""}.json`;
  const kept = existsSync(heardFile) ? (JSON.parse(readFileSync(heardFile, "utf8")) as Kept) : {};
  const quran = quranOf(reciter.riwaya);
  const timingsFile = `${dir}/${reciter.id}.json`;
  if (!existsSync(timingsFile))
    writeFileSync(timingsFile, JSON.stringify(await fetchTimings(quran.data, reciter)));
  const timings = JSON.parse(readFileSync(timingsFile, "utf8")) as Timings;
  // the sound, and the verse being recited at each moment (-1: silence, or the basmala before a sura)
  const sounds: Int16Array[] = [];
  const truth: { at: number; verse: number }[] = [];
  let length = 0;
  const tempo = Number(values.tempo);
  for (const piece of one.pieces) {
    if ("silence" in piece) {
      truth.push({ at: length / RATE, verse: -1 });
      sounds.push(new Int16Array(piece.silence * RATE));
      length += piece.silence * RATE;
      continue;
    }
    const mp3 = `${dir}/${reciter.id}-${String(piece.sura).padStart(3, "0")}.mp3`;
    if (!existsSync(mp3)) execFileSync("curl", ["-sfL", "-o", mp3, audioUrl(reciter, piece.sura)]);
    const from = piece.a === 0 ? 0 : verseSpan(timings, piece.sura, piece.a).start;
    const to = verseSpan(timings, piece.sura, piece.b).end;
    const raw = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-ss",
        String(from),
        "-t",
        String(to - from),
        "-i",
        mp3,
        "-af",
        `atempo=${tempo}`,
        "-ac",
        "1",
        "-ar",
        String(RATE),
        "-f",
        "s16le",
        "-",
      ],
      { maxBuffer: 1 << 28 },
    );
    if (piece.a === 0) truth.push({ at: length / RATE, verse: -1 });
    for (let aya = Math.max(1, piece.a); aya <= piece.b; aya++)
      truth.push({
        at: length / RATE + (verseSpan(timings, piece.sura, aya).start - from) / tempo,
        verse: quran.index(piece.sura, aya),
      });
    const pcm = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    sounds.push(pcm);
    length += pcm.length;
  }
  const sound = new Int16Array(length);
  let offset = 0;
  for (const s of sounds) {
    sound.set(s, offset);
    offset += s.length;
  }
  if (values.noise) {
    // a steady noise 15 dB or so below the voice (the same every run)
    let seed = 7;
    for (let k = 0; k < sound.length; k++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      sound[k] = Math.max(-32768, Math.min(32767, sound[k] * 0.5 + (seed / 0x7fffffff - 0.5) * 1500));
    }
  }
  const seconds = length / RATE;
  const trueAt = (time: number) => truth.findLast((x) => x.at <= time)?.verse ?? -1;

  const follower = new Follower(quran);
  follower.start(quran.index(...one.start));
  const shown: { at: number; verse: number }[] = [];
  let ms = 0;
  let turns = 0;
  let matching = 0;
  for (let time = 1.5; time < seconds;) {
    const end = Math.round(time * RATE);
    // the page records in overlapping pieces, a new one every 5 s, and sends the one before the last
    const span = values.window === "live" ? (time < 10 ? time : 5 + (time % 5)) : Number(values.window);
    const pcm = sound.slice(Math.max(0, end - Math.round(span * RATE)), end);
    // silence isn't sent (the page's own measure: app/ui/reciter.ts)
    const recent = pcm.subarray(-RATE * 1.5);
    const loud = Math.sqrt(recent.reduce((sum, v) => sum + v * v, 0) / recent.length) / 32768;
    let took = 0;
    if (loud > (values.noise ? 0.02 : 0.004)) {
      const key = `${number}|${JSON.stringify(one.pieces)}|${values.window}|${values.noise}|${tempo === 1 ? "" : `${tempo}|`}${end}`;
      let heard = kept[key];
      if (!heard) {
        const began = performance.now();
        const text = await transcribe(wav(pcm), "audio/wav", { language: "ar" }).catch(() => ""); // now and then it fails
        heard = kept[key] = { text, ms: Math.round(performance.now() - began) };
        if (turns % 20 === 0) writeFileSync(heardFile, JSON.stringify(kept));
      }
      const began = performance.now();
      const { verse, sure } = follower.heard(heard.text);
      matching = Math.max(matching, performance.now() - began);
      const taken = Number(values.took ?? heard.ms);
      took = taken / 1000;
      ms += taken;
      turns++;
      if (sure && shown.at(-1)?.verse !== verse) shown.push({ at: time + took, verse });
    }
    time = Math.round((time + Math.max(took, Number(values.every))) * 10) / 10;
  }
  writeFileSync(heardFile, JSON.stringify(kept));

  // how long each verse is shown after it starts, and how much of the time the page shows the right one
  const shownAt = (time: number) => shown.findLast((x) => x.at <= time)?.verse ?? -1;
  const lags: number[] = [];
  const missed: string[] = [];
  truth.forEach(({ at, verse }, k) => {
    if (verse < 0) return;
    const until = (truth[k + 1]?.at ?? seconds) + 3;
    if (shownAt(at) === verse) return void lags.push(0);
    const seen = shown.find((x) => x.verse === verse && x.at >= at && x.at < until);
    if (seen) lags.push(seen.at - at);
    else missed.push(`${quran.ref(verse).sura}:${quran.ref(verse).aya}`);
  });
  let right = 0,
    page = 0,
    far = 0,
    voiced = 0;
  for (let time = 1.5; time < seconds; time += 0.1) {
    const real = trueAt(time);
    if (real < 0) continue;
    voiced++;
    const seen = shownAt(time);
    if (seen === real) right++;
    if (seen >= 0) {
      const a = quran.ref(seen),
        b = quran.ref(real);
      if (quran.pageOf(a.sura, a.aya) === quran.pageOf(b.sura, b.aya)) page++;
      else far++;
    }
  }
  lags.sort((a, b) => a - b);
  const percent = (n: number) => `${Math.round((n / voiced) * 100)}%`;
  // moves to a verse not being recited then, nor just before
  const strays = shown.filter(
    ({ at, verse }) => trueAt(at) >= 0 && trueAt(at) !== verse && trueAt(at - 2.5) !== verse,
  );
  const row = {
    name: one.name,
    seconds: Math.round(seconds),
    verses: lags.length + missed.length,
    missed: missed.join(" "),
    lag: `${lags[lags.length >> 1]?.toFixed(1)} s, at most ${lags.at(-1)?.toFixed(1)}`,
    rightVerse: percent(right),
    strays: strays.length,
    rightPage: percent(page),
    otherPage: percent(far),
    model: `${Math.round(ms / Math.max(1, turns))} ms`,
    matching: `${Math.round(matching)} ms`,
  };
  console.log(JSON.stringify(row));
  if (values.each)
    for (const { at, verse } of shown) {
      const { sura, aya } = quran.ref(verse);
      const real = trueAt(at);
      console.log(
        `  ${at.toFixed(1)} s  ${sura}:${aya}   really ${real < 0 ? "-" : Object.values(quran.ref(real)).slice(0, 2).join(":")}`,
      );
    }
}
transcribe.close();
process.exit(0); // the speech engine keeps the process otherwise
