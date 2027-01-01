# Packaging and releasing hifz

The desktop app is Electron around hifz's own server (`shell/electron/`): the main process runs the server
(`src/server/hifz.ts`) on 127.0.0.1, and the window shows its page. Only that window gets in (the guard's
cookie, set in its session). The port is chosen once and kept in the data folder (`port`): the page's storage
(the page read, the view, the style, the study's progress) belongs to its address, so the same port keeps it
from one launch to the next.

## What a package holds, and what it doesn't

- **Holds**: Electron, the bundled main process, the built page, the icon, and Tanzil's sura names (CC BY 3.0).
  In the page, what listens to a recitation (`app/ui/dist/tilawa/`, 56 MB: Tilawa's models, its
  reference, and ONNX Runtime's WebAssembly, as npm has it), if `tools/fetch-tilawa.ts` was run before the build
  (without it, no Recite and no search by voice).
  Also, unpacked from the archive so other processes can run them (`dist/app/`, `asarUnpack`):
  - the tool servers (`chat-tools.mjs`, `shamela-tools.mjs`);
  - the agents' ACP adapters (`claude-agent-acp.mjs`, `codex-acp.mjs`, about 6 MB together);
  - dictation's engine, in `dist/speech/`: a copy of acp-chat's `speech-worker.mjs` (given to `speech()` as
    `worker`, which acp-chat forks on Electron as Node), and beside it, in
    `node_modules/`, what it loads native code with: transcribe-cpp, koffi, and the prebuilt libraries for
    the system and processor the package is for (`@transcribe-cpp/<system>`, `@koromix/koffi-<system>`).
    Some 68 MB on Linux, most of it ggml's Vulkan library: the AppImage went from 120 to 139 MB.

  `vp pack` bundles everything else; dictation's packages can't be (native libraries). `tools/speech-modules.ts`
  copies the worker and them, after `vp pack`, into `dist/speech/<platform>-<arch>/` for each system whose
  packages pnpm installed, and `builder.yml` puts the one being built into the package. `pnpm desktop` from
  the checkout uses this computer's.
- **Doesn't hold**:
  - **The mushaf.** The King Fahd Complex's text and font are fetched on the first launch, checked against
    pinned checksums (`src/data.ts`), into the data folder. They aren't in the repository either.
  - **Claude Code, Codex and opencode.** The adapters run on the person's own `claude` or `codex`
    (`CLAUDE_CODE_EXECUTABLE`, `CODEX_PATH`), found on PATH and in the folders installers use (acp-chat's `adapter` option).
    opencode speaks ACP itself. The adapters and the tool servers run on Electron's own Node
    (`ELECTRON_RUN_AS_NODE`), so no Node is needed.
  - **Dictation's models** (1.4 GB) and **ffmpeg**: each user fetches the models into
    `~/.local/share/acp-chat/models` and installs ffmpeg (README, "Dictation"). ffmpeg is looked for like the
    agents' programs (acp-chat's `findProgram`), so one installed with Homebrew is found though a Mac app's
    PATH lacks it.
  - **The classical library.** Each user fetches it: the Library's setup page downloads it from the dataset
    when asked (src/library-setup.ts, its lookup table built by the bundled `shamela-meta.mjs`, the books' own
    spelling fetched by `shamela-original.mjs`), or by hand (docs/development.md).

## Building

```bash
vp build && vp pack && node tools/speech-modules.ts
npx electron-builder --config shell/electron/builder.yml --linux AppImage rpm deb --x64 --publish never
```

Everything lands in `dist/packages/`: the AppImage, .rpm, .deb, and `latest-linux.yml` (what installed apps
read to find a new version: the files' names, sizes and sha512).

- On macOS, one machine builds both processors: install both's native packages and name them, or the
  staging stops (`pnpm install --cpu=arm64 --cpu=x64`, then `node tools/speech-modules.ts darwin-arm64
  darwin-x64`; CI does it).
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

## Android

The APK is built by [nodeapk](https://github.com/sigmaSd/nodeapk) from `shell/android/main.ts` (the `nodeapk`
block in `package.json`: the app id `io.github.sigmasd.hifz`, its `versionCode`, the microphone). Unlike the
desktop packages it **holds the mushaf**: the King Fahd Complex's text and font, built into `app/ui/dist` by
`tools/build-data.ts`, since the phone has no first launch with a computer's network to fetch them. F-Droid
lists it with the NonFreeAssets anti-feature for them.

nodeapk and node-android are submodules (`vendor/`), so that the APK is built from their sources, as F-Droid
builds it (`git submodule update --init` once). Node itself is node-android's release named by
`vendor/nodeapk/src/android/runtime.ts` (24.22.3-1); F-Droid builds it from source with
`vendor/node-android/build.sh`, from its own git checkout of Node's tag (`NODE_SRC`), byte for byte the same.
F-Droid's recipe downloads everything before the build (`pnpm install`, `tools/fetch-mushaf.ts`, `tools/fetch-tilawa.ts`), so that the
build itself needs no network; nodeapk's Android shell is Java, compiled by the image's JDK and the SDK's d8,
the same dex from any JDK.

ONNX Runtime's WebAssembly, which runs Tilawa's models, is built from source too (F-Droid asked for it): `tools/build-ort.sh`
puts it in `data/ort/`, where `tools/build-data.ts` prefers it to npm's. Same code and options as npm's, and the same
results on every test recording (2027-01-01). The compiler is Debian stable's emscripten, `3.1.69+dfsg-3`, and the build folder is
`/home/runner/work/ort-web`: another version or another folder gives other bytes, and F-Droid's APK must be the release's.
So it's built in a Debian 13 container with that folder in it (about 15 minutes):

```bash
apt-get install --no-install-recommends emscripten=3.1.69+dfsg-3 cmake ninja-build g++ git patch python3 curl
tools/build-ort.sh fetch && tools/build-ort.sh build
```

Release builds come from a fresh clone (a checkout's leftovers in `app/ui/public` would land in the APK), with
`data/ort/` built or copied in before `build-data.ts` (it says which ONNX Runtime it took):

```bash
git clone --recursive https://github.com/sigmaSd/hifz.git && cd hifz
pnpm install --frozen-lockfile && node tools/fetch-mushaf.ts && node tools/fetch-tilawa.ts && node tools/build-data.ts
pnpm exec vp build && pnpm exec vp pack
NODEAPK_KEYSTORE_PASSWORD=… node vendor/nodeapk/src/cli.ts build . --keystore ~/dev/sign-keys/hifz/hifz.keystore \
  --out hifz-<version>.apk
```

The key is kept outside the repository; every APK must be signed with it, or phones refuse to update over the
last one. Before publishing, build again with `--unsigned` in another fresh clone and check that F-Droid can
put the signature on it: `python tools/fdroid-match.py hifz-<version>.apk unsigned.apk` (fdroidserver
installed, apksigner on PATH). The APK goes to the release by hand: `gh release upload v<version> <apk>`.

For working on it, `vp run android-dev` builds this checkout as **حفظ Dev** (`io.github.sigmasd.hifz.dev`,
the orange icon, `app/icon-dev.png`, signed with nodeapk's debug key) and installs it on the phone connected
through adb, beside the release app. The desktop's `vp run install-dev` uses the same orange icon.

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

Dictation, December 2026, the AppImage on Fedora 45 with acp-chat 0.2.1 (`HIFZ_USERDATA` scratch, the models
in `~/.local/share/acp-chat/models`): the panel showed the microphone and the language choice; a recording (an
English sentence, as webm/opus) came back word for word, picked as English (5.6 s, the model loading) and on
Auto (2.8 s). The engine ran as one plain Node process (`ELECTRON_RUN_AS_NODE`, set by acp-chat), its libraries loaded
from the package's `app.asar.unpacked/dist/speech/node_modules`, on Vulkan. Not tried: the microphone through
the desktop window itself (its permission handler allows audio capture alone), and dictation on Windows and
macOS, whose packages carry their own native libraries (macOS: `NSMicrophoneUsageDescription` in Info.plist,
so macOS asks the first time).

The .deb and .rpm, and the Windows and macOS packages, are built by CI and haven't been started by anyone yet.
None is signed. On Windows, only a `claude.exe` / `codex.exe` is found: an npm-installed `codex.cmd` isn't,
because the adapters start the program without a shell.
