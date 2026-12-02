// Finding the agents' programs where the user installed them, also outside the menu's PATH.

import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vite-plus/test";
import { cliFolders, findCli } from "../src/clis.ts";

const home = mkdtempSync(join(tmpdir(), "hifz-clis-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));

function install(folder: string, name: string) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), "#!/bin/sh\n");
  chmodSync(join(folder, name), 0o755);
}

test.skipIf(process.platform === "win32")("clis: PATH first, then the installers' folders", () => {
  const onPath = join(home, "path-bin");
  install(join(home, ".local", "bin"), "claude");
  install(onPath, "claude");
  install(join(home, ".opencode", "bin"), "opencode");
  expect(findCli("claude", { home, path: onPath, platform: "linux" })).toBe(join(onPath, "claude"));
  expect(findCli("claude", { home, path: "", platform: "linux" })).toBe(
    join(home, ".local", "bin", "claude"),
  );
  expect(findCli("opencode", { home, path: "", platform: "linux" })).toBe(
    join(home, ".opencode", "bin", "opencode"),
  );
  expect(findCli("codex", { home, path: "", platform: "linux" })).toBeNull();
});

test.skipIf(process.platform === "win32")("clis: nvm's newest Node's global programs", () => {
  install(join(home, ".nvm", "versions", "node", "v9.11.2", "bin"), "codex");
  install(join(home, ".nvm", "versions", "node", "v24.11.0", "bin"), "codex");
  expect(findCli("codex", { home, path: "", platform: "linux" })).toBe(
    join(home, ".nvm", "versions", "node", "v24.11.0", "bin", "codex"),
  );
});

test("clis: on Windows, npm's folder and Claude Code's", () => {
  const folders = cliFolders({
    home: "C:\\Users\\a",
    path: "",
    platform: "win32",
    appData: "C:\\Users\\a\\AppData\\Roaming",
  });
  expect(folders).toContain(join("C:\\Users\\a", ".local", "bin"));
  expect(folders).toContain(join("C:\\Users\\a\\AppData\\Roaming", "npm"));
});
