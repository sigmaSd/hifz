# Packaging and releasing hifz

The desktop app is Electron around hifz's own server (`shell/electron/`): the main process runs the server
(`src/server/hifz.ts`) on 127.0.0.1 and a random port, and the window shows its page. Only that window gets in
(the guard's cookie, set in its session).

## What a package holds, and what it doesn't

- **Holds**: Electron, the bundled main process, the built page, the icon, and Tanzil's sura names (CC BY 3.0).
  Also, unpacked from the archive so other processes can run them (`dist/app/`, `asarUnpack`):
  - the tool servers (`chat-tools.mjs`, `shamela-tools.mjs`);
  - the agents' ACP adapters (`claude-agent-acp.mjs`, `codex-acp.mjs`, about 6 MB together).

  Nothing comes from node_modules: `vp pack` bundles everything.
- **Doesn't hold**:
  - **The mushaf.** The King Fahd Complex's text and font are fetched on the first launch, checked against
    pinned checksums (`src/data.ts`), into the data folder. They aren't in the repository either.
  - **The recitations' timings.** The first time the player needs a reciter, it fetches that reciter's timings
    from mp3quran.net, checked against the mushaf.
  - **Claude Code, Codex and opencode.** The adapters run on the person's own `claude` or `codex`
    (`CLAUDE_CODE_EXECUTABLE`, `CODEX_PATH`), found on PATH and in the folders installers use (acp-chat's `adapter` option).
    opencode speaks ACP itself. The adapters and the tool servers run on Electron's own Node
    (`ELECTRON_RUN_AS_NODE`), so no Node is needed.
  - **Dictation.** transcribe.cpp's native libraries (koffi) aren't packaged yet: it works from the source only.
  - **The classical library.** Each user fetches it (see the README) and names it in `config.json`.

## Building

```bash
vp build && vp pack
npx electron-builder --config shell/electron/builder.yml --linux AppImage rpm deb --x64 --publish never
```

Everything lands in `dist/packages/`: the AppImage, .rpm, .deb, and `latest-linux.yml` (what installed apps
read to find a new version: the files' names, sizes and sha512).

- `vp run appimage` builds the AppImage alone; `vp run install-app` also installs it for the current user.
- `vp run dist` checks first that the .rpm can be built here: it needs `rpm-build` and `libxcrypt-compat`
  (`tools/dist-check.ts` gives the `dnf` line).
- Build the AppImage before the rpm/deb when run separately: only the rpm/deb carry `resources/package-type`,
  which tells electron-updater not to update itself.
- Check a built .rpm has no `/usr/lib/.build-id` links (two Electron apps installed with dnf would conflict):
  `rpm -qlp dist/packages/hifz-*.rpm | grep -c build-id` must say 0.

From the checkout, `pnpm desktop` builds and starts the app (`--dev` prints a link that opens its page in a
browser). It uses the real data folder unless `HIFZ_USERDATA` names another: use a scratch one to test a
first launch. `--no-window` starts it without a window (screenshots: `tools/screenshots.ts`).

## Releasing

1. Raise `version` in `package.json`, and write `docs/releases/v<version>.md` with its screenshots
   (`docs/releases/images/`). These are hand-written notes for the people who use hifz: what changed for them,
   not commit messages. `vp test` fails while the notes are missing. Check that `vp outdated` and
   `vp pm audit` are clean. Commit, push, and wait for Check to pass on Linux, Windows and macOS.
2. Tag `v<version>` and push the tag (or `gh release create v<version>`, which makes the tag). The release
   workflow then:
   - checks that the tag matches the version;
   - creates a draft with the notes;
   - builds every system;
   - uploads the packages **with the update files** (`latest-linux.yml`, `latest.yml`, `latest-mac.yml`,
     `*.blockmap`);
   - publishes the release once every build passed.
3. A flaky job: `gh run rerun <id> --failed`; the publish job then runs.

Always upload a `latest*.yml` together with the packages it describes: it carries their sizes and hashes, and
an update whose hash doesn't match is refused. A tag push rebuilds and `--clobber`s anything uploaded by hand.

## Updates, as the user sees them

- **AppImage, Windows, macOS**: the app downloads a new version and checks its hash. The window then says
  "Hifz x.y.z is ready" with *Restart to update*; otherwise it installs when hifz is closed.
- **.rpm and .deb**: the window says "Hifz x.y.z is out" with *Download*, which opens the releases page.
  Installing needs root, so that's the package manager's job.
- **A copy started from the checkout** never asks.

## What has been tried

As of 0.1.0 (December 2026), on Fedora 45, only the Linux AppImage has been started:

- the first launch fetched the mushaf;
- Claude and Codex answered through the bundled adapters, on the installed `claude` and `codex`;
- the classical library's tools ran;
- with no agent installed, the chat said what to install.

The .deb and .rpm, and the Windows and macOS packages, are built by CI and haven't been started by anyone yet.
None is signed. On Windows, only a `claude.exe` / `codex.exe` is found: an npm-installed `codex.cmd` isn't,
because the adapters start the program without a shell.
