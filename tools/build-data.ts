// Turns each riwaya's verified text into the one JSON file the page loads for it (app/ui/public/quran/<id>.json,
// generated, not committed), and puts its font beside it (app/ui/public/fonts/<id>.ttf): src/data.ts
// buildQuran. The texts are the King Fahd Complex's packages (data/kfgqpc/, fetched by
// tools/fetch-mushaf.ts), the sura names Tanzil's (data/tanzil). Run by `pnpm start` / `pnpm ui`; on its own:
// `node tools/build-data.ts`. A riwaya whose package isn't here is left out, but the first (Qalun) is needed.
// And what the page listens to a recitation with (app/ui/tilawa.ts), if tools/fetch-tilawa.ts fetched its models:
// put together in app/ui/public/tilawa/, laid out as Tilawa asks for them, with each riwaya's words beside those
// of Hafs, the one it knows (src/words.ts).

import { fileURLToPath } from "node:url";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { buildQuran, packageFile, packageFont } from "../src/data.ts";
import type { QuranData } from "../src/quran.ts";
import { FIRST, RIWAYAT } from "../src/riwayat.ts";
import { pairWords, type Text, textOf } from "../src/words.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = `${root}app/ui/public`;
mkdirSync(`${out}/quran`, { recursive: true });
mkdirSync(`${out}/fonts`, { recursive: true });
// what this wrote before Hifz had riwayat
rmSync(`${out}/quran/quran.json`, { force: true });

const built = new Map<string, QuranData>();
for (const riwaya of RIWAYAT) {
  const zip = `${root}data/kfgqpc/${packageFile(riwaya)}`;
  if (!existsSync(zip)) {
    const say = `${riwaya.name.en}: ${packageFile(riwaya)} isn't here yet: run \`node tools/fetch-mushaf.ts\` first.`;
    if (riwaya === FIRST) {
      console.error(say);
      process.exit(1);
    }
    console.warn(`${say} Left out.`);
    continue;
  }
  const data = buildQuran(riwaya, zip, `${root}data/tanzil`);
  writeFileSync(`${out}/quran/${riwaya.id}.json`, JSON.stringify(data));
  built.set(riwaya.id, data);
  writeFileSync(`${out}/fonts/${riwaya.id}.ttf`, packageFont(zip));
  console.log(
    `${riwaya.id}.json: ${riwaya.name.en}, ${data.suras.length} suras, ${data.pages.length} pages, ${data.uthmani.length} verses`,
  );
}

const models = `${root}data/tilawa/models`;
rmSync(`${out}/tilawa`, { recursive: true, force: true });
if (existsSync(models)) {
  const packages = `${root}node_modules`;
  mkdirSync(`${out}/tilawa/reference`, { recursive: true });
  mkdirSync(`${out}/tilawa/ort`, { recursive: true });
  cpSync(models, `${out}/tilawa/models`, { recursive: true });
  copyFileSync(`${packages}/@tilawa/core/assets/ref-v6-45.json`, `${out}/tilawa/reference/ref-v6-45.json`);
  for (const file of ["LICENSE", "NOTICE.md"])
    copyFileSync(`${packages}/@tilawa/core/${file}`, `${out}/tilawa/${file}`);
  // what runs the models: ONNX Runtime (MIT), its plain build for one thread or several. The Android app's is
  // built from source by tools/build-ort.sh; without that, npm's (the desktop packages, and working on Hifz)
  const ownOrt = existsSync(`${root}data/ort/ort-wasm-simd-threaded.wasm`);
  for (const file of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"])
    copyFileSync(
      `${ownOrt ? `${root}data/ort` : `${packages}/onnxruntime-web/dist`}/${file}`,
      `${out}/tilawa/ort/${file}`,
    );
  console.log(`tilawa: ONNX Runtime ${ownOrt ? "built from source (data/ort)" : "as npm has it"}`);
  const reference = JSON.parse(readFileSync(`${out}/tilawa/reference/ref-v6-45.json`, "utf8")) as {
    dict: [string, ...unknown[]][];
    packedAyahs: [number, number, number[]][];
  };
  const hafs: Text[] = Array.from({ length: 114 }, () => []);
  for (const [sura, , words] of reference.packedAyahs)
    hafs[sura - 1].push(words.map((k) => reference.dict[k][0]));
  mkdirSync(`${out}/tilawa/words`, { recursive: true });
  for (const [id, data] of built) {
    if (id === "hafs") continue;
    const map = pairWords(hafs, textOf(data));
    writeFileSync(`${out}/tilawa/words/${id}.json`, JSON.stringify(map));
    console.log(
      `tilawa: ${id}, ${map.gaps.length} gaps, ${map.others.length} words said otherwise than in Hafs`,
    );
  }
  console.log(`tilawa: listening on the device, for ${[...built.keys()].join(" and ")}`);
} else
  console.warn("Tilawa's models aren't here (node tools/fetch-tilawa.ts): the page won't listen by itself.");
