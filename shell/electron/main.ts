// hifz in Electron. The main process runs hifz's server (src/server/hifz.ts) on 127.0.0.1 and a port of its
// own, the same from one launch to the next (steadyPort), and the window shows its page: only this window gets in (the guard's cookie, src/server/site.ts, is set
// here, in the window's session). All the Electron code is in this folder; the rest of hifz doesn't know it's
// there, and the checkout still runs in a browser (app/serve.ts).
//
// The first launch fetches the mushaf (the King Fahd Complex's text and font, 2.9 MB, checked against pinned
// checksums: src/data.ts) into the data folder: it isn't in the installer, as it isn't in the repository. The
// recitations' timings come the first time the player needs each.
//
//   --dev        print a link that opens the page in a normal browser (testing)
//   --no-window  start without the window (testing, screenshots; Ctrl+C stops it)
// HIFZ_USERDATA moves the data folder (testing: never the real chats and settings).

import { randomBytes } from "node:crypto";
import { createWriteStream, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { findProgram } from "@sigmasd/acp-chat";
import { app, BrowserWindow, dialog, Menu, session, shell } from "electron";
import { dataFolder } from "../../src/data.ts";
import { RECITERS } from "../../src/recitation.ts";
import { startHifz, type Hifz } from "../../src/server/hifz.ts";
import { AS_NODE, desktopAgents } from "./agents.ts";
import { appMenu } from "./menu.ts";
import { DOWNLOADS, installNow, watchUpdates } from "./updates.ts";
import { background, openWindow } from "./windows.ts";

/**
 * The server's port: the last launch's, kept in the data folder (`port`), so the page's address is the same
 * from one launch to the next. The page keeps what it remembers (the page read, the view, the style, the
 * study's progress…) in the browser's storage, which belongs to the address, port included: on another port
 * it would start afresh. The first launch, or when something else has taken it, another free one, kept
 * instead: out of the range systems give their own connections' ports from (Linux from 32768, Windows and
 * macOS from 49152), so nothing takes it by chance.
 */
async function steadyPort(file: string): Promise<number> {
  const free = (port: number) =>
    new Promise<boolean>((resolve) => {
      const probe = createServer();
      probe.once("error", () => resolve(false));
      probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
  let port = 0;
  try {
    port = Number(readFileSync(file, "utf8"));
  } catch {
    // the first launch
  }
  if (!(Number.isInteger(port) && port >= 1024 && port < 65536 && (await free(port)))) {
    port = 0;
    for (let tries = 0; tries < 50 && !port; tries++) {
      const candidate = 20000 + Math.floor(Math.random() * 12000);
      if (await free(candidate)) port = candidate;
    }
    if (!port) {
      // all taken (unheard of): any port the system gives, this launch only
      const probe = createServer().listen(0, "127.0.0.1");
      await new Promise((resolve) => probe.once("listening", resolve));
      port = (probe.address() as AddressInfo).port;
      await new Promise((resolve) => probe.close(resolve));
      return port;
    }
  }
  writeFileSync(file, String(port));
  return port;
}

/** The application's files: the checkout, or the package (this file is dist/app/electron.mjs in both). */
const APP_DIR = fileURLToPath(new URL("../../", import.meta.url));
/**
 * The bundled scripts other processes run (the tool servers, the agents' adapters): outside the package's
 * archive (builder.yml asarUnpack), where any process can read them.
 */
const UNPACKED = APP_DIR.replace(/app\.asar([\\/])/, "app.asar.unpacked$1");
const SCRIPTS = join(UNPACKED, "dist", "app");
/**
 * Dictation's engine (acp-chat's speech-worker.mjs) and the native packages it loads, in node_modules beside
 * it: the package carries its system's (builder.yml), the checkout has one folder per system
 * (tools/speech-modules.ts). On disk, as the system loads the libraries.
 */
const SPEECH = app.isPackaged
  ? join(UNPACKED, "dist", "speech")
  : join(APP_DIR, "dist", "speech", `${process.platform}-${process.arch}`);
const DEV = process.argv.includes("--dev");
const NO_WINDOW = process.argv.includes("--no-window");
const ICON = join(APP_DIR, "app", "icon.png");

if (process.env.HIFZ_USERDATA) app.setPath("userData", process.env.HIFZ_USERDATA);
// Chromium's own log lines: only fatal ones in the package (on GNOME's Wayland it writes one every few frames)
if (app.isPackaged) app.commandLine.appendSwitch("log-level", "3");

let mainWindow: BrowserWindow | null = null;
let quitting = false;

/**
 * The main process's output, kept for when something goes wrong (userData/journal.log, restarted past 5 MB):
 * a desktop app's stderr goes nowhere anyone looks. Still printed too, from a terminal.
 */
function journal() {
  const path = join(app.getPath("userData"), "journal.log");
  let big = false;
  try {
    big = statSync(path).size > 5_000_000;
  } catch {
    /* none yet */
  }
  mkdirSync(app.getPath("userData"), { recursive: true });
  const out = createWriteStream(path, { flags: big ? "w" : "a" });
  out.write(`\n--- ${new Date().toISOString()} Hifz ${app.getVersion()}\n`);
  for (const level of ["log", "warn", "error"] as const) {
    const print = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      out.write(`${args.map((a) => (a instanceof Error ? (a.stack ?? a.message) : String(a))).join(" ")}\n`);
      print(...args);
    };
  }
}

/** A small window saying what the first launch is doing, in both of the page's languages. */
function waitingWindow(): BrowserWindow {
  const dark = background() !== "#f6f4ee";
  const html = `<!doctype html><meta charset="utf-8"><title>Hifz</title>
<body style="margin:0;height:100vh;display:grid;place-content:center;gap:10px;text-align:center;font:15px/1.6 system-ui,sans-serif;background:${background()};color:${dark ? "#e6e8e3" : "#1f2421"}">
<div dir="rtl" style="font-size:18px">جارٍ تحميل المصحف لأول مرة…</div>
<div>Fetching the mushaf, the first time…</div>
<div style="opacity:.65;font-size:13px">2.9 MB · King Fahd Complex, Qalun 'an Nafi'</div></body>`;
  const win = new BrowserWindow({
    width: 460,
    height: 220,
    resizable: false,
    title: "Hifz",
    icon: ICON,
    backgroundColor: background(),
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
  });
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return win;
}

/** The mushaf fetched and built, asked again until it is or the user gives up (then hifz quits). */
async function fetchMushaf(data: ReturnType<typeof dataFolder>, waiting: BrowserWindow | null) {
  for (;;) {
    try {
      await data.prepare(console.log);
      return true;
    } catch (error) {
      console.error(error);
      if (!waiting) return false; // --no-window: said in the journal
      const { response } = await dialog.showMessageBox(waiting, {
        type: "error",
        message: "تعذّر تحميل المصحف · The mushaf couldn't be fetched",
        detail: `${(error as Error).message}\n\nهل أنت متصل بالإنترنت؟ · Are you online?`,
        buttons: ["إعادة المحاولة · Try again", "إغلاق · Quit"],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      });
      if (response === 1) return false;
    }
  }
}

async function main() {
  journal();
  Menu.setApplicationMenu(appMenu());
  const ses = session.defaultSession;
  // copying, and the microphone for dictation (the panel asks for sound alone): nothing else
  const allowed = (permission: string, media: string[] = []) =>
    permission === "clipboard-sanitized-write" ||
    (permission === "media" && media.length > 0 && media.every((type) => type === "audio"));
  ses.setPermissionRequestHandler((_wc, permission, done, details) =>
    done(allowed(permission, "mediaTypes" in details ? details.mediaTypes : [])),
  );
  ses.setPermissionCheckHandler((_wc, permission, _origin, details) =>
    allowed(permission, details.mediaType ? [details.mediaType] : []),
  );

  const userData = app.getPath("userData");
  const data = dataFolder(userData, join(APP_DIR, "data", "tanzil"));
  let waiting: BrowserWindow | null = null;
  if (!data.ready()) {
    waiting = NO_WINDOW ? null : waitingWindow();
    if (!(await fetchMushaf(data, waiting))) {
      quitting = true;
      app.quit();
      return;
    }
  }

  const update: { ready?: string; out?: string } = {};
  const token = randomBytes(24).toString("hex");
  let hifz: Hifz;
  try {
    hifz = await startHifz({
      page: join(APP_DIR, "app", "ui", "dist"),
      more: data.web,
      data: userData,
      configFile: join(userData, "config.json"),
      quranFile: data.quranFile,
      token,
      port: await steadyPort(join(userData, "port")),
      agents: () => desktopAgents(SCRIPTS, userData),
      // the tool servers, bundled, on Electron's Node; the Quran's in the data folder
      tools: (script) => ({
        command: process.execPath,
        args: [join(SCRIPTS, `${script}.mjs`)],
        env: { ...AS_NODE, HIFZ_QURAN: data.quranFile },
      }),
      // dictation (transcribe.cpp), when the speech model is there: acp-chat forks its engine on Electron as
      // Node, and it decodes recordings with the user's ffmpeg, found where installers put it
      speech: true,
      speechWorker: join(SPEECH, "speech-worker.mjs"),
      ffmpeg: findProgram("ffmpeg") ?? undefined,
      async prepare(path) {
        const reciter = RECITERS.find((r) => path === `/recitations/${r.id}.json`);
        if (reciter && !(await data.timings(reciter))) console.error(`${reciter.id}: timings not fetched`);
      },
      // the books for the user's phone (shell/android/main.ts), on the tailnet
      shareLibrary: true,
      desktop: {
        version: app.getVersion(),
        update: () => update,
        install: installNow,
        download: () => void shell.openExternal(DOWNLOADS),
        // the classical library's folder, when it's set up from the app: 30 GB, so on a disk of the user's
        // choice
        async chooseFolder() {
          const settings: Electron.OpenDialogOptions = {
            title: "Shamela",
            defaultPath: app.getPath("home"),
            properties: ["openDirectory", "createDirectory"],
          };
          const picked = mainWindow
            ? await dialog.showOpenDialog(mainWindow, settings)
            : await dialog.showOpenDialog(settings);
          return picked.canceled ? null : (picked.filePaths[0] ?? null);
        },
        // the mushaf themes' folder, for the reader's own (docs/themes.md)
        showFolder: (folder) => void shell.openPath(folder),
      },
      say: console.log,
    });
  } catch (error) {
    // a config.json that's wrong: said, so it can be fixed
    dialog.showErrorBox("Hifz", (error as Error).message);
    quitting = true;
    app.quit();
    return;
  }
  const origin = `http://127.0.0.1:${hifz.port}`;
  await ses.cookies.set({
    url: origin,
    name: "hifz-token",
    value: token,
    httpOnly: true,
    sameSite: "strict",
  });
  console.log(hifz.describe());
  watchUpdates(
    (version) => (update.ready = version), // offered in the window: "Restart to update"
    (version) => (update.out = version), // a .rpm or .deb: "Hifz 0.2.0 is out", with a button to download it
  );

  app.on("before-quit", () => {
    quitting = true;
    hifz.close();
  });
  const show = () => {
    const win = openWindow(origin, ICON); // windows.ts: our own title bar, locked down, remembered place
    win.on("closed", () => {
      mainWindow = null;
      if (!quitting) app.quit();
    });
    return win;
  };
  app.on("second-instance", () => {
    if (!mainWindow) mainWindow = show();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  if (DEV) console.log(`Hifz: ${origin}/?token=${token}`);
  if (!NO_WINDOW) mainWindow = show();
  waiting?.close(); // after the main window opened: closing the last window would quit
}

// one hifz: a second launch brings the first forward
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("window-all-closed", () => {
    if (!NO_WINDOW) app.quit();
  });
  // Ctrl+C (--no-window), or the session ending: quit as from the window, the agents stopped
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => app.quit());
  app
    .whenReady()
    .then(main)
    .catch((e: Error) => {
      console.error(e);
      dialog.showErrorBox("Hifz", `Hifz couldn't start: ${e.message}`);
      app.quit();
    });
}
