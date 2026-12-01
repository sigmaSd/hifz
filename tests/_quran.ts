// The real Quran data for tests, built from data/tanzil by tools/build-data.ts (run it first: `npm run data`).

import { readFileSync } from "node:fs";
import { Quran, type QuranData } from "../src/quran.ts";

export const quran = new Quran(
  JSON.parse(
    readFileSync(new URL("../app/ui/public/quran/quran.json", import.meta.url), "utf8"),
  ) as QuranData,
);
