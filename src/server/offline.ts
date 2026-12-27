// Recitations kept on this device, for listening offline (the player's save button, app/ui/player.ts): a
// reciter's sura files, fetched from where the player streams them (src/recitation.ts) one at a time, into
// <folder>/<reciter>/<sura>.mp3, named only once whole. The page plays them from /recitations/audio/…, in pieces
// (HTTP ranges), so it can seek in them as it does on the CDN.

import { createReadStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { createWriteStream } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { audioUrl, RECITERS, type Reciter } from "../recitation.ts";

export type OfflineState = {
  /** The suras kept, by reciter. */
  saved: Record<string, number[]>;
  /** The one coming now: how much of it. */
  downloading: { reciter: string; sura: number; done: number; total: number } | null;
  /** Those after it, by reciter. */
  queued: Record<string, number[]>;
  /** The last one that couldn't be fetched. */
  failed: { reciter: string; sura: number } | null;
};

export type Offline = {
  state(): OfflineState;
  save(reciter: string, suras: number[]): void;
  remove(reciter: string, suras: number[]): void;
  /** The response for /recitations/audio/<reciter>/<sura>.mp3, or null when it isn't one. */
  route(path: string, request: Request): Response | null;
  stop(): void;
};

const name = (sura: number) => `${String(sura).padStart(3, "0")}.mp3`;
const valid = (sura: number) => Number.isInteger(sura) && sura >= 1 && sura <= 114;

export function offlineRecitations(folder: string, fetcher: typeof fetch = fetch): Offline {
  const queue: { reciter: Reciter; sura: number }[] = [];
  let downloading: OfflineState["downloading"] = null;
  let failed: OfflineState["failed"] = null;
  let abort: AbortController | null = null;

  const file = (reciter: string, sura: number) => join(folder, reciter, name(sura));

  async function next(): Promise<void> {
    if (downloading) return;
    const item = queue.shift();
    if (!item) return;
    const { reciter, sura } = item;
    const target = file(reciter.id, sura);
    if (existsSync(target)) return next();
    downloading = { reciter: reciter.id, sura, done: 0, total: 0 };
    abort = new AbortController();
    const part = `${target}.part`;
    try {
      mkdirSync(join(folder, reciter.id), { recursive: true });
      const response = await fetcher(audioUrl(reciter, sura), { signal: abort.signal });
      if (!response.ok || !response.body) throw new Error(`${response.status}`);
      downloading.total = Number(response.headers.get("content-length")) || 0;
      const counting = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream);
      counting.on("data", (chunk: Buffer) => {
        if (downloading) downloading.done += chunk.length;
      });
      await pipeline(counting, createWriteStream(part));
      renameSync(part, target);
    } catch {
      rmSync(part, { force: true });
      if (!abort.signal.aborted) failed = { reciter: reciter.id, sura };
    }
    downloading = null;
    abort = null;
    return next();
  }

  function byReciter(items: { reciter: Reciter | string; sura: number }[]) {
    const out: Record<string, number[]> = {};
    for (const { reciter, sura } of items) {
      const id = typeof reciter === "string" ? reciter : reciter.id;
      (out[id] ??= []).push(sura);
    }
    return out;
  }

  return {
    state() {
      const saved: Record<string, number[]> = {};
      for (const reciter of RECITERS) {
        const dir = join(folder, reciter.id);
        if (!existsSync(dir)) continue;
        const suras = readdirSync(dir)
          .filter((f) => /^\d{3}\.mp3$/.test(f))
          .map((f) => Number(f.slice(0, 3)))
          .sort((a, b) => a - b);
        if (suras.length > 0) saved[reciter.id] = suras;
      }
      return { saved, downloading: downloading && { ...downloading }, queued: byReciter(queue), failed };
    },
    save(id, suras) {
      const reciter = RECITERS.find((r) => r.id === id);
      if (!reciter) return;
      failed = null;
      for (const sura of suras) {
        if (!valid(sura) || existsSync(file(id, sura))) continue;
        if (downloading?.reciter === id && downloading.sura === sura) continue;
        if (queue.some((q) => q.reciter.id === id && q.sura === sura)) continue;
        queue.push({ reciter, sura });
      }
      void next();
    },
    remove(id, suras) {
      if (!RECITERS.some((r) => r.id === id)) return;
      for (const sura of suras) {
        if (!valid(sura)) continue;
        const at = queue.findIndex((q) => q.reciter.id === id && q.sura === sura);
        if (at >= 0) queue.splice(at, 1);
        if (downloading?.reciter === id && downloading.sura === sura) abort?.abort();
        rmSync(file(id, sura), { force: true });
      }
    },
    route(path, request) {
      const m = /^\/recitations\/audio\/([a-z-]+)\/(\d{3})\.mp3$/.exec(path);
      if (!m || !RECITERS.some((r) => r.id === m[1])) return null;
      const at = file(m[1], Number(m[2]));
      if (!existsSync(at)) return new Response("Not kept here.", { status: 404 });
      const size = statSync(at).size;
      const headers: Record<string, string> = {
        "content-type": "audio/mpeg",
        "accept-ranges": "bytes",
        "cache-control": "no-cache",
      };
      const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
      let start = 0;
      let end = size - 1;
      if (range && (range[1] || range[2])) {
        if (range[1]) {
          start = Number(range[1]);
          if (range[2]) end = Math.min(Number(range[2]), size - 1);
        } else start = Math.max(0, size - Number(range[2]));
        if (start > end || start >= size)
          return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
      }
      const partial = Boolean(range && (range[1] || range[2]));
      const body =
        request.method === "HEAD"
          ? null
          : (Readable.toWeb(createReadStream(at, { start, end })) as unknown as ReadableStream);
      return new Response(body, {
        status: partial ? 206 : 200,
        headers: {
          ...headers,
          "content-length": String(end - start + 1),
          ...(partial ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
        },
      });
    },
    stop() {
      queue.length = 0;
      abort?.abort();
    },
  };
}
