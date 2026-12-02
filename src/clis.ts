// The agents' own programs, as the user installed them: `claude` (Claude Code), `codex`, `opencode`. The desktop
// app ships only the small ACP adapters and runs them on these (shell/electron/agents.ts), so the user signs in
// to their subscription as they always do, and each program updates itself.
//
// An app started from the desktop's menu gets the session's PATH, which often lacks the folders these install
// into (~/.local/bin, npm's global folder…): those are looked in too.

import { accessSync, constants, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

export type Where = { path?: string; home?: string; platform?: NodeJS.Platform; appData?: string };

/** The folders looked in, in order: PATH, then where installers and package managers put programs. */
export function cliFolders({
  path = process.env.PATH ?? "",
  home = homedir(),
  platform = process.platform,
  appData = process.env.APPDATA ?? "",
}: Where = {}): string[] {
  const at = (...parts: string[]) => join(home, ...parts);
  const nvm = (() => {
    try {
      // the newest Node nvm installed: where `npm install -g` put them
      const versions = readdirSync(at(".nvm", "versions", "node")).sort((a, b) =>
        b.localeCompare(a, "en", { numeric: true }),
      );
      return versions.length ? [at(".nvm", "versions", "node", versions[0], "bin")] : [];
    } catch {
      return [];
    }
  })();
  const usual =
    platform === "win32"
      ? [at(".local", "bin"), ...(appData ? [join(appData, "npm")] : []), at(".opencode", "bin")]
      : [
          at(".local", "bin"), // Claude Code's and Codex's installers
          at(".claude", "local"), // Claude Code's older local install
          at(".opencode", "bin"), // opencode's installer
          at(".npm-global", "bin"),
          at(".bun", "bin"),
          at(".volta", "bin"),
          ...nvm,
          "/usr/local/bin",
          "/opt/homebrew/bin",
          "/usr/bin",
        ];
  return [...new Set([...path.split(delimiter).filter(Boolean), ...usual])];
}

/**
 * The program's full path, or null when it isn't installed. On Windows only an .exe: the adapters start it
 * without a shell, which can't run npm's .cmd wrappers.
 */
export function findCli(name: string, where: Where = {}): string | null {
  const names = (where.platform ?? process.platform) === "win32" ? [`${name}.exe`] : [name];
  for (const folder of cliFolders(where)) {
    for (const file of names) {
      const candidate = join(folder, file);
      try {
        accessSync(candidate, constants.X_OK);
        return candidate;
      } catch {
        // not here
      }
    }
  }
  return null;
}
