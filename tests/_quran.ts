// The real Quran data for tests, one Quran per riwaya, built from the King Fahd Complex's packages by
// tools/build-data.ts (fetch them, then build: `node tools/fetch-mushaf.ts && node tools/build-data.ts`).

import { readFileSync } from "node:fs";
import { Quran, type QuranData } from "../src/quran.ts";

const load = (id: string) =>
  new Quran(
    JSON.parse(
      readFileSync(new URL(`../app/ui/public/quran/${id}.json`, import.meta.url), "utf8"),
    ) as QuranData,
  );

/** Qalun 'an Nafi': the riwaya the tests check by default. */
export const quran = load("qalun");
/** Hafs 'an Asim. */
export const hafs = load("hafs");
