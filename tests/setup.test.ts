import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { riwayaOf } from "../src/riwayat.ts";
import { checkoutTools, checkShamela, companionSetup, shamelaInstructions } from "../src/server/setup.ts";

const qalun = riwayaOf("qalun")!;
const hafs = riwayaOf("hafs")!;

test("setup: the library's tools and instructions only when it's configured", () => {
  const plain = companionSetup({}, checkoutTools("/app/"), "/q/qalun.json");
  expect(plain.toolServers.map((s) => s.name)).toEqual(["hifz"]);
  expect(plain.instructions).not.toContain(shamelaInstructions(qalun));
  const full = companionSetup({ shamela: "/srv/shamela" }, checkoutTools("/app/"), "/q/qalun.json");
  expect(full.toolServers.map((s) => s.name)).toEqual(["hifz", "shamela"]);
  expect(full.toolServers[1]).toMatchObject({
    args: ["/app/app/shamela-tools.ts"],
    env: { SHAMELA_DATA: "/srv/shamela" },
  });
  expect(full.instructions).toContain(shamelaInstructions(qalun));
  // the desktop app's: Electron as Node, its env kept beside the library's
  const desktop = companionSetup(
    { shamela: "/srv/shamela" },
    (script) => ({
      command: "/opt/Hifz/hifz",
      args: [`/res/${script}.mjs`],
      env: { ELECTRON_RUN_AS_NODE: "1" },
    }),
    "/q/qalun.json",
  );
  expect(desktop.toolServers[1]).toMatchObject({
    command: "/opt/Hifz/hifz",
    args: ["/res/shamela-tools.mjs"],
    env: { ELECTRON_RUN_AS_NODE: "1", SHAMELA_DATA: "/srv/shamela" },
  });
});

test("setup: the companion is told of the config's riwaya, and its tools read that riwaya's text", () => {
  const first = companionSetup({}, checkoutTools("/app/"), "/q/qalun.json");
  expect(first.instructions).toContain(qalun.companion.mushaf);
  expect(first.toolServers[0]).toMatchObject({ env: { HIFZ_QURAN: "/q/qalun.json" } });
  const other = companionSetup(
    { riwaya: "hafs", shamela: "/srv/shamela" },
    checkoutTools("/app/"),
    "/q/hafs.json",
  );
  expect(other.instructions).toContain(hafs.companion.mushaf);
  expect(other.instructions).not.toContain(qalun.companion.mushaf);
  expect(other.instructions).toContain(shamelaInstructions(hafs));
  expect(other.toolServers[0]).toMatchObject({ env: { HIFZ_QURAN: "/q/hafs.json" } });
  // a riwaya Hifz doesn't know: the first
  expect(companionSetup({ riwaya: "warsh" }, checkoutTools("/app/"), "/q/x").instructions).toContain(
    qalun.companion.mushaf,
  );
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
