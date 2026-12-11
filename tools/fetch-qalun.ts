// `node tools/fetch-qalun.ts`: fetches the mushaf's package (text and font) into data/kfgqpc/, checked against a pinned
// checksum (src/data.ts fetchQalun: where they come from and why). The files aren't committed: the Complex
// reserves its rights, and grants free use, so each user fetches them.

import { fileURLToPath } from "node:url";
import { fetchQalun } from "../src/data.ts";

await fetchQalun(fileURLToPath(new URL("../data/kfgqpc/", import.meta.url)), console.log);
