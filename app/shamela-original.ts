// The classical library's original text fetched and matched in a process of its own (src/library-original.ts),
// for the library's setup (src/library-setup.ts): progress as JSON lines on stdout, {phase, done, total}, then
// {kept, files}. Run with the library's folder as its argument. Only the id and text columns of each Parquet
// file are fetched (HTTP ranges, hyparquet), zstd-decompressed by Node.

import { zstdDecompressSync } from "node:zlib";
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects } from "hyparquet";
import { buildOriginal, SHAMELA_ORIGINAL } from "../src/library-original.ts";

const folder = process.argv[2];
if (!folder) {
  console.error("usage: shamela-original <folder>");
  process.exit(2);
}

async function read(name: string): Promise<{ id: string; text: string }[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      const file = await asyncBufferFromUrl({ url: `${SHAMELA_ORIGINAL.base}${name}` });
      const metadata = await parquetMetadataAsync(file);
      return (await parquetReadObjects({
        file,
        metadata,
        columns: ["id", "text"],
        compressors: {
          ZSTD: (input: Uint8Array, size: number) =>
            new Uint8Array(zstdDecompressSync(input)).subarray(0, size),
        },
      })) as { id: string; text: string }[];
    } catch (error) {
      if (attempt >= 3) throw new Error(`${name}: ${(error as Error).message}`);
      await new Promise((resolve) => setTimeout(resolve, 3000 * attempt));
    }
  }
}

const result = await buildOriginal(folder, read, SHAMELA_ORIGINAL.files, (report) =>
  console.log(JSON.stringify(report)),
);
console.log(JSON.stringify(result));
