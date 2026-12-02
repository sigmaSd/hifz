import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { checkoutTools, checkShamela, companionSetup, SHAMELA_INSTRUCTIONS } from "../src/server/setup.ts";

test("setup: the library's tools and instructions only when it's configured", () => {
  const plain = companionSetup({}, checkoutTools("/app/"));
  expect(plain.toolServers.map((s) => s.name)).toEqual(["hifz"]);
  expect(plain.instructions).not.toContain(SHAMELA_INSTRUCTIONS);
  const full = companionSetup({ shamela: "/srv/shamela" }, checkoutTools("/app/"));
  expect(full.toolServers.map((s) => s.name)).toEqual(["hifz", "shamela"]);
  expect(full.toolServers[1]).toMatchObject({
    args: ["/app/app/shamela-tools.ts"],
    env: { SHAMELA_DATA: "/srv/shamela" },
  });
  expect(full.instructions).toContain(SHAMELA_INSTRUCTIONS);
  // the desktop app's: Electron as Node, its env kept beside the library's
  const desktop = companionSetup({ shamela: "/srv/shamela" }, (script) => ({
    command: "/opt/Hifz/hifz",
    args: [`/res/${script}.mjs`],
    env: { ELECTRON_RUN_AS_NODE: "1" },
  }));
  expect(desktop.toolServers[1]).toMatchObject({
    command: "/opt/Hifz/hifz",
    args: ["/res/shamela-tools.mjs"],
    env: { ELECTRON_RUN_AS_NODE: "1", SHAMELA_DATA: "/srv/shamela" },
  });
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
