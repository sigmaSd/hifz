// Setting the classical library up from the app (src/library-setup.ts), on a small made-up library with the
// real one's schema, compressed and split in two as the dataset is, served here: the parts checked and
// resumed, unpacked, the lookup table built, the folder named in the config; a part that isn't what it should
// be refused; not enough space said before anything starts.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { zstdCompressSync } from "node:zlib";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";
import { librarySetup, withLibrary, type Dataset } from "../src/library-setup.ts";
import { libraryReader } from "../src/library.ts";
import { buildShamelaMeta } from "../src/shamela-meta.ts";

const folder = mkdtempSync(join(tmpdir(), "hifz-library-setup-"));
let server: Server;
let dataset: Dataset;
let served: Record<string, Buffer> = {};
/** Requests seen, with their range. */
const asked: string[] = [];

beforeAll(async () => {
  // the library: two books, made-up commentary (not scripture)
  const made = join(folder, "made.db");
  const db = new DatabaseSync(made);
  db.exec(`CREATE VIRTUAL TABLE chunks USING fts5(text_norm, point_id UNINDEXED, book_id UNINDEXED,
    title UNINDEXED, author UNINDEXED, page UNINDEXED, category_ar UNINDEXED, tokenize = 'unicode61')`);
  const add = db.prepare(
    "INSERT INTO chunks(rowid, text_norm, point_id, book_id, title, author, page, category_ar) VALUES (?,?,?,?,?,?,?,?)",
  );
  for (let n = 1; n <= 40; n++)
    add.run(
      n,
      `كلام في الصفحه ${n} ${"وشرح ".repeat(20)}`,
      `p${n}`,
      n <= 25 ? "7" : "9",
      n <= 25 ? "تفسير مثال" : "رساله",
      "مؤلف",
      `P${n}`,
      "التفسير",
    );
  db.close();
  const compressed = zstdCompressSync(readFileSync(made));
  rmSync(made);
  const half = Math.floor(compressed.length / 2);
  served = { aa: compressed.subarray(0, half), ab: compressed.subarray(half) };
  server = createServer((request, response) => {
    const suffix = request.url!.split(".").pop()!;
    const body = served[suffix];
    asked.push(`${suffix} ${request.headers.range ?? ""}`.trim());
    if (!body) return void response.writeHead(404).end();
    const range = /^bytes=(\d+)-$/.exec(request.headers.range ?? "");
    if (range) {
      const from = Number(range[1]);
      response.writeHead(206, { "content-length": body.length - from });
      return void response.end(body.subarray(from));
    }
    response.writeHead(200, { "content-length": body.length });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
  dataset = {
    base: `http://127.0.0.1:${port}/`,
    parts: [
      ["aa", sha(served.aa), served.aa.length],
      ["ab", sha(served.ab), served.ab.length],
    ],
    database: 1_000_000,
    lookup: 100_000,
    page: "https://example.org/dataset",
  };
}, 60_000); // a slow Windows runner took over 10 s to make the made-up library
afterAll(() => {
  server.closeAllConnections();
  server.close();
  rmSync(folder, { recursive: true, force: true });
}, 60_000);

const settled = async (setup: ReturnType<typeof librarySetup>) => {
  for (let n = 0; n < 500; n++) {
    const state = setup.state();
    if (state.step === "done" || state.step === "failed" || state.step === "idle") return state;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("the setup didn't finish");
};

test("setup: downloaded (resumed where it stopped), unpacked, its lookup built, named in the config", async () => {
  const library = join(folder, "library");
  const config = join(folder, "config.json");
  writeFileSync(config, JSON.stringify({ speech: "/models/x.gguf" }));
  // half of the first part already there, from a download that stopped
  mkdirSync(library);
  writeFileSync(join(library, "bm25_shamela.db.zst.aa.part"), served.aa.subarray(0, 100));
  const setup = librarySetup({
    folder: library,
    dataset,
    lookup: async (at, progress) => void buildShamelaMeta(at, progress),
    configure: (at) => withLibrary(config, at),
  });
  expect(setup.state()).toMatchObject({
    step: "idle",
    folder: library,
    download: served.aa.length + served.ab.length,
  });
  setup.start();
  expect(await settled(setup)).toMatchObject({ step: "done", need: 0 });
  expect(asked).toEqual(["aa bytes=100-", "ab"]);
  // the library, readable as the app reads it; the parts gone; the config kept, with the folder
  expect(existsSync(join(library, "bm25_shamela.db.zst.aa"))).toBe(false);
  expect(statSync(join(library, "meta.db")).size).toBeGreaterThan(0);
  const opened = [
    new DatabaseSync(join(library, "bm25_shamela.db"), { readOnly: true }),
    new DatabaseSync(join(library, "meta.db"), { readOnly: true }),
  ];
  const reader = libraryReader(opened[0], opened[1]);
  expect(reader.books({ query: "مثال" }).map((book) => book.id)).toEqual([7]);
  expect(reader.book(7)!.pages).toHaveLength(25);
  for (const database of opened) database.close(); // Windows can't delete an open file
  expect(JSON.parse(readFileSync(config, "utf8"))).toEqual({ speech: "/models/x.gguf", shamela: library });
  // already there: started again, only named
  const again = librarySetup({ folder: library, dataset, lookup: async () => {}, configure: () => {} });
  again.start();
  expect(again.state().step).toBe("done");
});

test("setup: a part that isn't what it should be is refused, and downloaded again next time", async () => {
  const library = join(folder, "wrong");
  const bad = { ...dataset, parts: [["aa", "0".repeat(64), served.aa.length], dataset.parts[1]] } as Dataset;
  const setup = librarySetup({ folder: library, dataset: bad, lookup: async () => {}, configure: () => {} });
  setup.start();
  const state = await settled(setup);
  expect(state.step).toBe("failed");
  expect(state.error).toMatch(/checksum/);
  expect(existsSync(join(library, "bm25_shamela.db.zst.aa"))).toBe(false);
  expect(existsSync(join(library, "bm25_shamela.db.zst.aa.part"))).toBe(false);
});

test("setup: not enough space is said before anything is downloaded", () => {
  const huge = { ...dataset, database: 1e18 };
  const setup = librarySetup({
    folder: join(folder, "huge"),
    dataset: huge,
    lookup: async () => {},
    configure: () => {},
  });
  setup.start();
  expect(setup.state()).toMatchObject({ step: "failed", error: expect.stringMatching(/not enough space/) });
});
