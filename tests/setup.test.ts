import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { checkShamela, companionSetup, SHAMELA_INSTRUCTIONS } from "../src/server/setup.ts";

test("setup: the library's tools and instructions only when it's configured", () => {
  const plain = companionSetup("/app/", {});
  expect(plain.toolServers.map((s) => s.name)).toEqual(["hifz"]);
  expect(plain.instructions).not.toContain(SHAMELA_INSTRUCTIONS);
  const full = companionSetup("/app/", { shamela: "/srv/shamela" });
  expect(full.toolServers.map((s) => s.name)).toEqual(["hifz", "shamela"]);
  expect(full.toolServers[1]).toMatchObject({
    args: ["/app/app/shamela-tools.ts"],
    env: { SHAMELA_DATA: "/srv/shamela" },
  });
  expect(full.instructions).toContain(SHAMELA_INSTRUCTIONS);
});

test("setup: a library folder without its files is reported", () => {
  const folder = mkdtempSync(join(tmpdir(), "hifz-setup-"));
  try {
    expect(checkShamela(folder)).toBe(`${folder} has no bm25_shamela.db or meta.db`);
    writeFileSync(join(folder, "bm25_shamela.db"), "");
    writeFileSync(join(folder, "meta.db"), "");
    expect(checkShamela(folder)).toBeNull();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
