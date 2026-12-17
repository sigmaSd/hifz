// `node tools/fetch-mushaf.ts`: fetches every riwaya's package from the King Fahd Complex (each one's text and
// font: src/riwayat.ts) into data/kfgqpc/, checked against a pinned checksum (src/data.ts fetchPackage: where
// they come from and why). The files aren't committed: the Complex reserves its rights, and grants free use, so
// each user fetches them.

import { fileURLToPath } from "node:url";
import { fetchPackage } from "../src/data.ts";
import { RIWAYAT } from "../src/riwayat.ts";

const folder = fileURLToPath(new URL("../data/kfgqpc/", import.meta.url));
for (const riwaya of RIWAYAT) await fetchPackage(riwaya, folder, console.log);
