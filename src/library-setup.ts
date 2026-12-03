// Setting the classical library up from the app (the Library's setup page, app/ui/library.ts), for people who
// won't follow the README in a terminal. It's the same library, fetched from the same place: the
// Maktabati/shamela-bm25 dataset on Hugging Face, pinned to one revision, each part checked against its sha256.
// hifz ships none of it (the books' rights are their own): the user starts the download, into a folder of
// their choice.
//
//   1. download  the 14 parts (6.4 GB), each to <part>.part, resumed where it stopped (HTTP ranges), named only
//                once whole and with its sha256
//   2. unpack    the parts, one zstd stream, into bm25_shamela.db (23 GB); the parts go once it's whole
//   3. lookup    meta.db, built in a process of its own (src/shamela-meta.ts: minutes, synchronously)
//   4. the folder written into the config: the server picks it up (src/server/hifz.ts watches the config)
//
// Each step skips what's already there, so starting again after a stop (or a restart) goes on from there.

import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress } from "node:zlib";
import { SHAMELA_ORIGINAL } from "./library-original.ts";

/** The dataset: where its parts are, each one's suffix, sha256 and size; what they unpack to. */
export type Dataset = {
  /** The parts' folder, with a trailing slash; each part is <base>bm25_shamela.db.zst.<suffix>. */
  base: string;
  parts: [suffix: string, sha256: string, bytes: number][];
  /** bm25_shamela.db's size once unpacked, and meta.db's about: for the space needed. */
  database: number;
  lookup: number;
  /** Its page, for the user to see what it is. */
  page: string;
};

/** Maktabati/shamela-bm25 as of 4 June 2026 (revision 623434bc): 8,589 books, CC BY-SA 4.0 by its card. */
export const SHAMELA = {
  base: "https://huggingface.co/datasets/Maktabati/shamela-bm25/resolve/623434bc5b8df6428113df501356af14a64b176a/",
  parts: [
    ["aa", "f9c4578df7e4bfd61d00c5adec3e1f094d1ce620821989063c50d1a7214d40a8", 524288000],
    ["ab", "2046822b56d4e87f611f0b3d16988e7b08292be07ce2e09a596bccef4bc48f95", 524288000],
    ["ac", "0eff9b66684d5ce400750a756eaf67c3828fa524c00789bd6393b595e4782707", 524288000],
    ["ad", "8b3613159b48ab10c1a64dd2fc2c23dbdcf7f180fd28a011de55527908dd2f3c", 524288000],
    ["ae", "a68fdbf15934fe3ca1a3b6cc2abf553e4060878d17eed2473a5f2c716d92dc9e", 524288000],
    ["af", "a1cf8294b5db1123004397c181a826153c267d524225b4ec4afa8659936dc335", 524288000],
    ["ag", "8a255b77969e507d5fa5338bdcdc4c09f8d57b3b8a636f215407b2dcfc0437d3", 524288000],
    ["ah", "25f5491a6ea8e766f48c2a35b3ca15446bcd4fc91e78db1c0a185609349f9c3a", 524288000],
    ["ai", "ced384e25c6f1ec5203f4002a8e998a23308faf197c410c5f656538dcc76c301", 524288000],
    ["aj", "6773d2e9c24c086600e69fe92e486746301d9d74a99ca4d279cdd993ea8b9faa", 524288000],
    ["ak", "12b251f7b5a7470be13d42fc28e85bef1208568a50c55389b2d9171edced08a6", 524288000],
    ["al", "10e333a5849d36f1b4c780583be83e94ce9c3b93ac8270dd8d8f3368882fd35f", 524288000],
    ["am", "1eac8759d5f521837c7ca1087023f78cbc6a6e32beb5cbeb0014807b42b2131a", 524288000],
    ["an", "c5902a0eef8804d45c5320cfb7979039a3abc1ffc793d644afa57ee905056535", 76729552],
  ],
  database: 24_631_762_944,
  lookup: 692_297_728,
  page: "https://huggingface.co/datasets/Maktabati/shamela-bm25",
} satisfies Dataset;

export type SetupStep = "idle" | "download" | "unpack" | "lookup" | "original" | "done" | "failed";

/** How the setup stands, for the page. */
export type SetupState = {
  step: SetupStep;
  folder: string;
  /** Bytes the remaining steps need on the folder's disk, and what's free there (null: unknown). */
  need: number;
  free: number | null;
  /** The step under way: how far, in its own units (bytes, or passages for the lookup). */
  done?: number;
  total?: number;
  error?: string;
  /** The dataset's page, the download's size and the library's once set up, to say what it is. */
  page: string;
  download: number;
  size: number;
  /**
   * The books' own spelling (src/library-original.ts): whether it's here, which part of its step is under
   * way, and its download, size on disk and page.
   */
  original: { here: boolean; phase?: "prepare" | "download"; download: number; size: number; page: string };
};

export type SetupOptions = {
  /** Where it goes unless the user picks another folder. */
  folder: string;
  /** Builds meta.db in a process of its own, reporting how far (src/shamela-meta.ts). */
  lookup(folder: string, progress: (done: number, total: number) => void, signal: AbortSignal): Promise<void>;
  /**
   * Fetches the books' own spelling in a process of its own, reporting how far (src/library-original.ts);
   * without it, it isn't offered.
   */
  original?: (
    folder: string,
    progress: (report: { phase: "prepare" | "download"; done: number; total: number }) => void,
    signal: AbortSignal,
  ) => Promise<void>;
  /** Names the library's folder in the config (the server then opens it). */
  configure(folder: string): void;
  dataset?: Dataset;
  log?: (line: string) => void;
};

const DATABASE = "bm25_shamela.db";
const partFile = (folder: string, suffix: string) => join(folder, `${DATABASE}.zst.${suffix}`);

/** What's free on the disk that holds `folder` (or would: its nearest existing parent). */
function freeSpace(folder: string): number | null {
  let at = folder;
  while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
  try {
    const stats = statfsSync(at);
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}

/** The library's setup: its state for the page, and starting or stopping it. One at a time. */
export function librarySetup(options: SetupOptions) {
  const dataset = options.dataset ?? SHAMELA;
  const download = dataset.parts.reduce((sum, [, , bytes]) => sum + bytes, 0);
  let folder = options.folder;
  let step: SetupStep = "idle";
  let progress: { done: number; total: number } | null = null;
  let error: string | undefined;
  let running: AbortController | null = null;
  let phase: "prepare" | "download" | undefined;
  /** The books' own spelling asked for with this run. */
  let withOriginal = false;
  const hasOriginal = (at: string) => existsSync(join(at, "original.db"));
  /** It, as the remaining steps need on disk: the database, and the ids' table while it's built. */
  // the ids' table is 1.3 GB (measured)
  const originalNeed = (at: string) => (hasOriginal(at) ? 0 : SHAMELA_ORIGINAL.size + 1_500_000_000);

  const ready = (at: string) => existsSync(join(at, DATABASE)) && existsSync(join(at, "meta.db"));
  /** What the steps still to do will need on disk (the parts go once unpacked). */
  const need = (at: string) => {
    const database = existsSync(join(at, DATABASE));
    const parts = database
      ? 0
      : dataset.parts.reduce((sum, [suffix, , bytes]) => {
          const file = partFile(at, suffix);
          const partial = existsSync(`${file}.part`) ? statSync(`${file}.part`).size : 0;
          return sum + (existsSync(file) ? 0 : bytes - partial);
        }, 0);
    return parts + (database ? 0 : dataset.database) + (existsSync(join(at, "meta.db")) ? 0 : dataset.lookup);
  };

  async function run(signal: AbortSignal): Promise<void> {
    mkdirSync(folder, { recursive: true });
    if (!existsSync(join(folder, DATABASE))) {
      step = "download";
      progress = { done: 0, total: download };
      for (const [suffix, sha256, bytes] of dataset.parts) {
        await fetchPart(
          `${dataset.base}${DATABASE}.zst.${suffix}`,
          partFile(folder, suffix),
          sha256,
          bytes,
          progress,
          signal,
        );
      }
      step = "unpack";
      progress = { done: 0, total: download };
      await unpack(folder, dataset, progress, signal);
    }
    if (!existsSync(join(folder, "meta.db"))) {
      step = "lookup";
      progress = { done: 0, total: 1 };
      const going = progress;
      await options.lookup(folder, (done, total) => Object.assign(going, { done, total }), signal);
    }
    // the library opens now, while its own spelling comes
    options.configure(folder);
    if (withOriginal && options.original && !hasOriginal(folder)) {
      step = "original";
      progress = { done: 0, total: 1 };
      const going = progress;
      await options.original(
        folder,
        (report) => {
          phase = report.phase;
          Object.assign(going, { done: report.done, total: report.total });
        },
        signal,
      );
      phase = undefined;
      options.configure(folder); // again: the server opens original.db
    }
    step = "done";
    progress = null;
  }

  return {
    state(): SetupState {
      return {
        step,
        folder,
        need: step === "done" ? 0 : need(folder),
        free: freeSpace(folder),
        ...(progress ? { done: progress.done, total: progress.total } : {}),
        ...(error ? { error } : {}),
        page: dataset.page,
        download,
        size: dataset.database + dataset.lookup,
        original: {
          here: hasOriginal(folder),
          ...(phase ? { phase } : {}),
          download: SHAMELA_ORIGINAL.download,
          size: SHAMELA_ORIGINAL.size,
          page: SHAMELA_ORIGINAL.page,
        },
      };
    },
    /** Another folder, before it starts. */
    choose(at: string): void {
      if (running) throw new Error("the library is being set up: stop it first");
      folder = at;
      step = "idle";
      error = undefined;
    },
    /**
     * Starts (or goes on with) the setup, unless it's under way: with `original`, the books' own spelling too
     * (alone, when the library is already here).
     */
    start(original = false): void {
      if (running) return;
      withOriginal = original && Boolean(options.original);
      if (ready(folder) && (!withOriginal || hasOriginal(folder))) {
        options.configure(folder);
        step = "done";
        return;
      }
      const free = freeSpace(folder);
      const needed = need(folder) + (withOriginal ? originalNeed(folder) : 0);
      if (free !== null && free < needed) {
        step = "failed";
        error = `not enough space: ${Math.ceil(needed / 1e9)} GB needed, ${Math.floor(free / 1e9)} GB free`;
        return;
      }
      error = undefined;
      const controller = new AbortController();
      running = controller;
      void run(controller.signal)
        .catch((failure: Error) => {
          step = controller.signal.aborted ? (ready(folder) ? "done" : "idle") : "failed";
          phase = undefined;
          if (!controller.signal.aborted) error = failure.message;
          progress = null;
          options.log?.(`library setup: ${failure.message}`);
        })
        .finally(() => (running = null));
    },
    /** Stops it; what's downloaded stays, to go on from next time. */
    stop(): void {
      running?.abort();
    },
  };
}

/** One part: resumed from <file>.part where it stopped, checked whole against its sha256, then named. */
async function fetchPart(
  url: string,
  file: string,
  sha256: string,
  bytes: number,
  progress: { done: number },
  signal: AbortSignal,
): Promise<void> {
  if (existsSync(file)) {
    progress.done += bytes;
    return;
  }
  const partial = `${file}.part`;
  let have = existsSync(partial) ? statSync(partial).size : 0;
  if (have > bytes) {
    rmSync(partial);
    have = 0;
  }
  if (have < bytes) {
    const response = await fetch(url, {
      signal,
      redirect: "follow",
      headers: have > 0 ? { range: `bytes=${have}-` } : {},
    });
    if (!response.ok || !response.body) throw new Error(`${url}: ${response.status} ${response.statusText}`);
    // a server that ignores the range sends the whole file again: start over
    if (have > 0 && response.status !== 206) have = 0;
    progress.done += have;
    const counted = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        progress.done += chunk.length;
        done(null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      counted,
      createWriteStream(partial, { flags: have > 0 ? "a" : "w" }),
      { signal },
    );
  } else progress.done += have;
  // the whole file, from the disk: what was there before this run counts too
  const hash = createHash("sha256");
  await pipeline(createReadStream(partial), hash);
  const sum = hash.digest("hex");
  if (sum !== sha256) {
    rmSync(partial, { force: true });
    throw new Error(`${file}: checksum ${sum}, expected ${sha256}; downloaded again next time`);
  }
  renameSync(partial, file);
}

/** The parts, in order, one zstd stream, into bm25_shamela.db (through .tmp); then the parts go. */
async function unpack(
  folder: string,
  dataset: Dataset,
  progress: { done: number },
  signal: AbortSignal,
): Promise<void> {
  const files = dataset.parts.map(([suffix]) => partFile(folder, suffix));
  async function* parts() {
    for (const file of files) {
      for await (const chunk of createReadStream(file)) {
        progress.done += (chunk as Buffer).length;
        yield chunk as Buffer;
      }
    }
  }
  const temporary = join(folder, `${DATABASE}.tmp`);
  try {
    await pipeline(Readable.from(parts()), createZstdDecompress(), createWriteStream(temporary), { signal });
  } catch (failure) {
    rmSync(temporary, { force: true });
    throw failure;
  }
  renameSync(temporary, join(folder, DATABASE));
  for (const file of files) rmSync(file, { force: true });
}

/** The config with the library's folder in it, the rest kept. */
export function withLibrary(configFile: string, folder: string): void {
  let config: Record<string, unknown> = {};
  try {
    config = JSON.parse(readFileSync(configFile, "utf8")) as Record<string, unknown>;
  } catch {
    // none yet (or unreadable: replaced)
  }
  mkdirSync(dirname(configFile), { recursive: true });
  writeFileSync(configFile, `${JSON.stringify({ ...config, shamela: folder }, null, 2)}\n`);
}
