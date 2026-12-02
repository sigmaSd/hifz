// Screenshots of hifz's page, for the README, the release notes and the blog: Electron offscreen (no window
// shown), light and/or dark, at 2× for sharp text. hifz runs on sample data (a scratch data folder, started
// with --dev --no-window: HIFZ_USERDATA=<folder> electron . --dev --no-window), and this opens its page with
// the printed link.
//   electron tools/screenshots.ts '<link with ?token=…>' [out-dir]
// Only the page is captured, not the window's buttons around it. Edit SHOTS for the release at hand.
// No top-level await before app is ready: Electron's ESM entry would hang (app.whenReady().then(main)).

import { app, BrowserWindow, nativeTheme } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Shot {
  name: string; // file name, without extension
  path: string; // the page, on the app's origin
  theme: "light" | "dark";
  lang?: "ar" | "en";
  before?: string; // a script run in the page first (open a view, click…)
  width?: number;
  height?: number;
}
const VERSE = "/#v=2:236"; // in Qalun's count (Hafs's 2:238): "Guard strictly the prayers, and the middle prayer"
const CITED = `/#src=1504620&q=${encodeURIComponent("تصلى في سواد من الليل وبياض من النهار")}`;
/** The chat from its start: the question, then the answer's beginning. */
const CHAT_TOP = `(() => {
  const root = document.querySelector("acp-chat").shadowRoot;
  for (const el of root.querySelectorAll("*")) if (el.scrollHeight > el.clientHeight + 20) el.scrollTop = 0;
})()`;
const SHOTS: Shot[] = [
  { name: "companion-light", path: VERSE, theme: "light", before: CHAT_TOP },
  { name: "companion-dark", path: VERSE, theme: "dark", before: CHAT_TOP },
  { name: "library-dark", path: CITED, theme: "dark", before: CHAT_TOP },
  { name: "library-light", path: CITED, theme: "light", before: CHAT_TOP },
  { name: "card", path: VERSE, theme: "dark", before: CHAT_TOP, width: 1100, height: 688 }, // the blog's 880×550, ×1.25
];
const WIDTH = 1280,
  HEIGHT = 800,
  ZOOM = 2; // the page laid out at WIDTH×HEIGHT CSS px, captured at ZOOM×

const [link, out = "docs/releases/images"] = process.argv.slice(2);
if (!link?.includes("?token=")) {
  console.error("usage: electron tools/screenshots.ts '<link printed by --dev>' [out-dir]");
  process.exit(2);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  mkdirSync(out, { recursive: true });
  const origin = new URL(link).origin;
  const win = new BrowserWindow({
    show: false,
    width: WIDTH * ZOOM,
    height: HEIGHT * ZOOM,
    webPreferences: { offscreen: true, zoomFactor: ZOOM, sandbox: true, contextIsolation: true },
  });
  await win.loadURL(link); // the ?token= becomes the guard's cookie in this session
  for (const shot of SHOTS) {
    // the constructor clamps the size to the screen's: set again, per shot
    win.setContentSize((shot.width ?? WIDTH) * ZOOM, (shot.height ?? HEIGHT) * ZOOM);
    nativeTheme.themeSource = shot.theme; // the page's prefers-color-scheme
    if (shot.lang)
      await win.webContents.executeJavaScript(
        `localStorage.setItem("hifz.lang", ${JSON.stringify(shot.lang)})`,
      );
    await win.loadURL("about:blank"); // else a hash-only change to the page it's on fails to load
    await win.loadURL(new URL(shot.path, origin).href);
    await sleep(2500); // the mushaf, the chat restored, fonts settled
    if (shot.before) {
      await win.webContents.executeJavaScript(shot.before);
      await sleep(1000);
    }
    const image = await win.webContents.capturePage();
    const file = join(out, `${shot.name}.png`);
    writeFileSync(file, image.toPNG());
    console.log(file);
  }
  app.quit();
}

app
  .whenReady()
  .then(main)
  .catch((e: Error) => {
    console.error(e);
    app.exit(1);
  });
