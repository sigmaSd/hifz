// Turns each riwaya's verified text into the one JSON file the page loads for it (app/ui/public/quran/<id>.json,
// generated, not committed), and puts its font beside it (app/ui/public/fonts/<id>.ttf): src/data.ts
// buildQuran. The texts are the King Fahd Complex's packages (data/kfgqpc/, fetched by
// tools/fetch-mushaf.ts), the sura names Tanzil's (data/tanzil). Run by `pnpm start` / `pnpm ui`; on its own:
// `node tools/build-data.ts`. A riwaya whose package isn't here is left out, but the first (Qalun) is needed.

import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { buildQuran, packageFile, packageFont } from "../src/data.ts";
import { FIRST, RIWAYAT } from "../src/riwayat.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = `${root}app/ui/public`;
mkdirSync(`${out}/quran`, { recursive: true });
mkdirSync(`${out}/fonts`, { recursive: true });
// what this wrote before Hifz had riwayat
rmSync(`${out}/quran/quran.json`, { force: true });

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
  writeFileSync(`${out}/fonts/${riwaya.id}.ttf`, packageFont(zip));
  console.log(
    `${riwaya.id}.json: ${riwaya.name.en}, ${data.suras.length} suras, ${data.pages.length} pages, ${data.uthmani.length} verses`,
  );
}
