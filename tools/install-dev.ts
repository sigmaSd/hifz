// Make the Hifz in the desktop menu run this checkout (`vp run install-dev`), for working on it: every launch
// rebuilds the page and its data, the Electron entry and dictation's engine folder (a second or two) and starts Electron on
// the source, so what opens is always the code as it is now. A build that fails keeps the last one.
//   ~/.local/bin/hifz                         the launcher (a shell script)
//   ~/.local/share/applications/hifz.desktop  the menu entry, pointing at it
// `vp run install-app` puts an installed AppImage there instead. The app's own files (~/.config/Hifz: the
// mushaf, the chats, config.json) are the same for both and not touched; updates don't apply (Electron's
// updater only runs in a packaged app). As in Tandem.

import { chmod, copyFile, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const home = process.env.HOME!;
const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const bin = `${home}/.local/bin/hifz`;
const desktop = `${home}/.local/share/applications/hifz.desktop`;
const iconDir = `${home}/.local/share/icons/hicolor/scalable/apps`;

await mkdir(`${home}/.local/bin`, { recursive: true });
await rm(bin).catch(() => {}); // an AppImage's symlink
await writeFile(
  bin,
  `#!/bin/sh
# Hifz from the checkout at ${root} (written by its tools/install-dev.ts;
# \`vp run install-app\` there installs the AppImage instead)
cd "${root}" || exit 1
export PATH="$HOME/.local/share/vite-plus/bin:$HOME/.local/bin:$PATH" # the menu's PATH has no node or vp
log="\${XDG_STATE_HOME:-$HOME/.local/state}/hifz-dev-build.log"
mkdir -p "$(dirname "$log")"
# the page and its data, the Electron entry and dictation's engine as the source is now; on failure the last build stays
# (see the log)
{ node tools/build-data.ts && node_modules/.bin/vp build && node_modules/.bin/vp pack && node tools/speech-modules.ts; } > "$log" 2>&1
exec node_modules/.bin/electron . "$@"
`,
);
await chmod(bin, 0o755);

await mkdir(iconDir, { recursive: true });
// the dev icon (orange, not green): never mistaken for an installed release
await copyFile(`${root}/app/icon-dev.svg`, `${iconDir}/hifz.svg`);
// only refresh an existing cache: creating one could hide icons other apps install later
const hicolor = `${home}/.local/share/icons/hicolor`;
if (
  await stat(`${hicolor}/icon-theme.cache`).then(
    () => true,
    () => false,
  )
)
  await new Promise((done) => execFile("gtk-update-icon-cache", ["-f", "-t", hicolor], () => done(null)));
await mkdir(`${home}/.local/share/applications`, { recursive: true });
await writeFile(
  desktop,
  `[Desktop Entry]
Type=Application
Name=Hifz Dev
Comment=A Quran reader for memorizing, with an AI companion
Exec=${bin} %U
Icon=hifz
Terminal=false
StartupWMClass=hifz
Categories=Education;
Keywords=quran;mushaf;hifz;memorize;qalun;hafs;
`,
);
console.log(`Hifz in the menu now runs ${root}:\n  ${bin}\n  ${desktop}`);
