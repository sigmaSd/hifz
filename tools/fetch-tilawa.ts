// `node tools/fetch-tilawa.ts`: fetches the models Tilawa listens to a recitation with (app/ui/tilawa.ts, on
// the device itself) into data/tilawa/, about 40 MB, each checked against the checksum its package gives
// (@tilawa/core, itself pinned in pnpm-lock.yaml). tools/build-data.ts puts them in the page's files; in a
// build without them there's no Recite and no search by voice. MIT, its notices beside them.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MODEL_REGISTRY } from "@tilawa/core";

const FROM = "https://tilawa.dev/v6/";
const folder = fileURLToPath(new URL("../data/tilawa/", import.meta.url));
const { tiers, verifier } = MODEL_REGISTRY;
const lite = tiers.find((tier) => tier.tier === "lite")!;
for (const { path, checksum } of [
  { path: `${lite.base}${lite.manifest.file}`, checksum: lite.sha256 },
  { path: `${verifier.base}${verifier.file}`, checksum: verifier.sha256 },
]) {
  const file = join(folder, path);
  const right = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex") === checksum;
  if (existsSync(file) && right(readFileSync(file))) {
    console.log(`${path}: already here, checksum right`);
    continue;
  }
  const response = await fetch(`${FROM}${path}`);
  if (!response.ok) throw new Error(`${path}: ${response.status} ${response.statusText}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!right(bytes)) throw new Error(`${path}: not the file its checksum says; not saved`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  console.log(`${path}: ${bytes.length.toLocaleString()} bytes, checksum right`);
}
