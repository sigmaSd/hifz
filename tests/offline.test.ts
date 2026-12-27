// Recitations kept on the device (src/server/offline.ts), with a made-up file in the CDN's place: saved once
// whole, listed, served in pieces as the player seeks, removed; one that can't be fetched said so, and
// nothing half-written left.

import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, expect, test } from "vite-plus/test";
import { RECITERS } from "../src/recitation.ts";
import { offlineRecitations } from "../src/server/offline.ts";

// in the checkout's own ignored folder, not the system's temporary one
const base = join(import.meta.dirname, "..", "local");
mkdirSync(base, { recursive: true });
const folder = mkdtempSync(join(base, "test-offline-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const audio = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251));
const asked: string[] = [];
const fake = (async (input: string | URL | Request) => {
  const url = String(input);
  asked.push(url);
  if (url.endsWith("/002.mp3")) return new Response("gone", { status: 404 });
  return new Response(audio, { headers: { "content-length": String(audio.length) } });
}) as typeof fetch;

const settled = async (offline: ReturnType<typeof offlineRecitations>) => {
  for (let i = 0; i < 100 && offline.state().downloading; i++) await new Promise((r) => setTimeout(r, 10));
};

test("a sura saved, listed, read in pieces, removed", async () => {
  const offline = offlineRecitations(folder, fake);
  offline.save("husary", [1, 1, 999]);
  await settled(offline);
  expect(asked).toEqual(["https://cdn.mp3quran.net/audio/mahmoud-husary/r5/001.mp3"]);
  expect(offline.state().saved).toEqual({ husary: [1] });

  const whole = offline.route("/recitations/audio/husary/001.mp3", new Request("http://x/"))!;
  expect(whole.status).toBe(200);
  expect(Buffer.from(await whole.arrayBuffer())).toEqual(audio);

  const piece = offline.route(
    "/recitations/audio/husary/001.mp3",
    new Request("http://x/", { headers: { range: "bytes=1000-1999" } }),
  )!;
  expect(piece.status).toBe(206);
  expect(piece.headers.get("content-range")).toBe("bytes 1000-1999/5000");
  expect(Buffer.from(await piece.arrayBuffer())).toEqual(audio.subarray(1000, 2000));

  const tail = offline.route(
    "/recitations/audio/husary/001.mp3",
    new Request("http://x/", { headers: { range: "bytes=-100" } }),
  )!;
  expect(tail.headers.get("content-range")).toBe("bytes 4900-4999/5000");

  expect(offline.route("/recitations/audio/husary/003.mp3", new Request("http://x/"))!.status).toBe(404);
  expect(offline.route("/recitations/husary.json", new Request("http://x/"))).toBeNull();
  expect(offline.route("/recitations/audio/nobody/001.mp3", new Request("http://x/"))).toBeNull();

  offline.remove("husary", [1]);
  expect(offline.state().saved).toEqual({});
});

test("one that can't be fetched: said so, nothing left behind", async () => {
  const offline = offlineRecitations(folder, fake);
  offline.save("husary", [2]);
  await settled(offline);
  expect(offline.state().failed).toEqual({ reciter: "husary", sura: 2 });
  expect(existsSync(join(folder, "husary", "002.mp3.part"))).toBe(false);
  expect(offline.state().saved).toEqual({});
});

test("every reciter's saved sura is found again", async () => {
  const offline = offlineRecitations(folder, fake);
  for (const { id } of RECITERS) {
    offline.save(id, [1]);
    await settled(offline);
    const saved = offline.route(`/recitations/audio/${id}/001.mp3`, new Request("http://x/"));
    expect(saved?.status, id).toBe(200);
    offline.remove(id, [1]);
  }
});
