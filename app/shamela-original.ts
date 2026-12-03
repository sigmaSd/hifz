// The classical library's original text fetched and matched in a process of its own (src/library-original.ts),
// for the library's setup (src/library-setup.ts): progress as JSON lines on stdout, {phase, done, total}, then
// {kept, files}. Run with the library's folder as its argument. Only the id and text columns of each Parquet
// file are fetched (HTTP ranges, hyparquet), zstd-decompressed by Node.
//
// Hugging Face serves each connection slowly (150 KB/s to 1.2 MB/s, measured), so a big range is fetched as
// 4 MB pieces, 8 at a time, each retried on its own: 2.7× faster where it was tried, near the line's own speed.

import { zstdDecompressSync } from "node:zlib";
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects, type AsyncBuffer } from "hyparquet";
import { buildOriginal, SHAMELA_ORIGINAL } from "../src/library-original.ts";

const PIECE = 4 << 20;
const AT_ONCE = 8;

const folder = process.argv[2];
if (!folder) {
  console.error("usage: shamela-original <folder>");
  process.exit(2);
}

/** A ranged read tried three times, waiting longer each time. */
async function retried<T>(what: string, run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= 3) throw new Error(`${what}: ${(error as Error).message}`);
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

/** `file`, its big ranges read as pieces fetched side by side. */
function inPieces(file: AsyncBuffer): AsyncBuffer {
  return {
    byteLength: file.byteLength,
    async slice(start, end = file.byteLength) {
      if (end - start <= PIECE) return retried(`bytes ${start}-${end}`, async () => file.slice(start, end));
      const pieces: [number, number][] = [];
      for (let at = start; at < end; at += PIECE) pieces.push([at, Math.min(at + PIECE, end)]);
      const out = new Uint8Array(end - start);
      let next = 0;
      const worker = async () => {
        while (next < pieces.length) {
          const [from, to] = pieces[next++];
          const bytes = await retried(`bytes ${from}-${to}`, async () => file.slice(from, to));
          out.set(new Uint8Array(bytes), from - start);
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
      return out.buffer;
    },
  };
}

async function read(name: string): Promise<{ id: string; text: string }[]> {
  return retried(name, async () => {
    const file = inPieces(await asyncBufferFromUrl({ url: `${SHAMELA_ORIGINAL.base}${name}` }));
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
  });
}

const result = await buildOriginal(folder, read, SHAMELA_ORIGINAL.files, (report) =>
  console.log(JSON.stringify(report)),
);
console.log(JSON.stringify(result));
