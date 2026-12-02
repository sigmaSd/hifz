// Turns the mushaf's verified text into the one JSON file the page loads (app/ui/public/quran/quran.json,
// generated, not committed), and puts its font beside it (app/ui/public/fonts/): src/data.ts buildQuran.
// The text is the King Fahd Complex's Qalun data (data/kfgqpc/, fetched by tools/fetch-qalun.ts), the sura
// names Tanzil's (data/tanzil). Run by `pnpm start` / `pnpm ui`; on its own: `node tools/build-data.ts`.

import { fileURLToPath } from "node:url";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { buildQuran, QALUN_FONT, QALUN_TEXT } from "../src/data.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = `${root}data/kfgqpc/${QALUN_TEXT}`;
const font = `${root}data/kfgqpc/${QALUN_FONT}`;
if (!existsSync(source) || !existsSync(font)) {
  console.error("The Qalun text isn't here yet: run `node tools/fetch-qalun.ts` first.");
  process.exit(1);
}

const data = buildQuran(source, `${root}data/tanzil`);
mkdirSync(`${root}app/ui/public/quran`, { recursive: true });
writeFileSync(`${root}app/ui/public/quran/quran.json`, JSON.stringify(data));
mkdirSync(`${root}app/ui/public/fonts`, { recursive: true });
copyFileSync(font, `${root}app/ui/public/fonts/qaloon.woff2`);
console.log(
  `quran.json: ${data.riwaya}, ${data.suras.length} suras, ${data.pages.length} pages, ${data.uthmani.length} verses`,
);
