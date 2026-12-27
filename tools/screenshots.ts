// Screenshots of hifz's page, for the README, the release notes and the blog: Electron offscreen (no window
// shown), light and/or dark, at 2× for sharp text. hifz runs on sample data (a scratch data folder, started
// with --dev --no-window: HIFZ_USERDATA=<folder> electron . --dev --no-window), and this opens its page with
// the printed link.
//   electron tools/screenshots.ts '<link with ?token=…>' [out-dir] [readme|phone]
// The phone's (`phone`): the Android app's page at a phone's size, from its entry run on the computer
// (NODEAPK_DATA=<folder> node dist/android/android.mjs, with "computer" in its config.json for the companion and
// the books).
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
/** The middle-prayer chat from the History, scrolled to its first "from the source" mark. */
const SOURCE_MARKS = `(async () => {
  const root = document.querySelector("acp-chat").shadowRoot;
  root.querySelector(".history").click();
  await new Promise((r) => setTimeout(r, 800));
  const chat = [...root.querySelectorAll(".past li")].find((li) => li.textContent.includes("الوسطى"));
  (chat.querySelector("button, a") ?? chat).click();
  await new Promise((r) => setTimeout(r, 1500));
  [...root.querySelectorAll("a.check")].find((a) => !a.textContent.trim().endsWith("✓"))?.scrollIntoView({ block: "center" });
})()`;
/** The microphone pressed with no speech model on the computer: its download offered. */
const SET_UP_DICTATION = `(async () => {
  const root = document.querySelector("acp-chat").shadowRoot;
  root.querySelector(".mic").click();
})()`;
/** The Library's button with no library on the computer: its setup page. */
const LIBRARY_SETUP = `(async () => {
  document.getElementById("library-open").click();
  await new Promise((r) => setTimeout(r, 800));
  // the test's own folder: a plausible one instead
  const where = document.querySelector(".lib-setup-where code");
  if (where) where.textContent = "/home/alex/Shamela";
})()`;
/** The middle-prayer chat opened from the History, from its start, then `then` (more of the page's script). */
const withChat = (then = "") => `(async () => {
  const root = document.querySelector("acp-chat").shadowRoot;
  root.querySelector(".history").click();
  await new Promise((r) => setTimeout(r, 800));
  const chat = [...root.querySelectorAll(".past li")].find((li) => li.textContent.includes("الوسطى"));
  (chat.querySelector("button, a") ?? chat).click();
  await new Promise((r) => setTimeout(r, 1500));
  for (const el of root.querySelectorAll("*")) if (el.scrollHeight > el.clientHeight + 20) el.scrollTop = 0;
  ${then}
})()`;

/** The README's (docs/screenshots/): `electron tools/screenshots.ts '<link>' docs/screenshots readme`. */
const README_SHOTS: Shot[] = [
  { name: "companion", path: VERSE, theme: "light", before: withChat() },
  {
    name: "test",
    path: "/#p=50",
    theme: "light",
    before: withChat(`document.querySelector('.modes [data-mode="first_word"]').click();`),
  },
  {
    name: "study",
    path: VERSE,
    theme: "light",
    before: withChat(`document.getElementById("study-open").click();`),
  },
  {
    name: "listen",
    path: "/#p=2",
    theme: "light",
    before: withChat(`document.getElementById("listen").click();`),
  },
  { name: "library", path: CITED, theme: "dark", before: withChat() },
];
/** A book's page, then the offer of the books' own spelling under it. */
const ORIGINAL_OFFER = `(async () => {
  await new Promise((r) => setTimeout(r, 1500));
  document.querySelector(".lib-get-original").click();
})()`;
/** The bar while the library downloads: the ring shown as it is at 34% (sample data, no download made). */
const DOWNLOAD_RING = `(async () => {
  const chip = document.getElementById("library-progress");
  chip.hidden = false;
  chip.style.setProperty("--done", "0.34");
  chip.querySelector(".lib-progress-text").textContent = "34%";
})()`;
/** The player opened and Play pressed: it spins while the recitation loads (a scratch data folder: the
 * reciter's timings not fetched yet). */
const PLAY_LOADING = `(async () => {
  document.getElementById("listen").click();
  await new Promise((r) => setTimeout(r, 300));
  document.querySelector(".player .play").click();
  await new Promise((r) => setTimeout(r, 400));
})()`;
/** A mushaf style chosen from the bar's menu (app/ui/themes.ts), by its name there. */
const STYLE = (name: string) => `(async () => {
  document.getElementById("theme").click();
  await new Promise((r) => setTimeout(r, 500));
  [...document.querySelectorAll("#themes [role=menuitemradio]")].find((b) => b.textContent === ${JSON.stringify(name)}).click();
  await new Promise((r) => setTimeout(r, 800));
})()`;
/** The style menu opened, a style chosen: the styles, then the page's size. */
const STYLE_MENU = (name: string) => `(async () => {
  await ${STYLE(name)};
  document.getElementById("theme").click();
  await new Promise((r) => setTimeout(r, 600));
})()`;
/** The player opened on the page shown, its save button's menu open. */
const SAVE_MENU = `(async () => {
  document.getElementById("listen").click();
  await new Promise((r) => setTimeout(r, 1000));
  document.querySelector(".player-save").click();
  await new Promise((r) => setTimeout(r, 400));
})()`;
/** A phone's screen, in CSS px. */
const PHONE = { width: 390, height: 844 };
/** The place picker opened, and these words typed. */
const SEARCH = (typed: string) => `(async () => {
  document.getElementById("place").click();
  const input = document.getElementById("picker-input");
  input.value = ${JSON.stringify(typed)};
  input.dispatchEvent(new Event("input"));
})()`;
/** The player opened, repeating the sura, and playing its page's third verse. */
const PLAYING = `(async () => {
  document.getElementById("listen").click();
  const repeat = document.querySelector(".player-repeat");
  repeat.value = "sura";
  repeat.dispatchEvent(new Event("change"));
  const next = document.querySelectorAll(".player-buttons button")[2];
  next.click();
  await new Promise((r) => setTimeout(r, 6000)); // the timings, fetched the first time
  next.click();
  await new Promise((r) => setTimeout(r, 3000));
})()`;
const PHONE_SHOTS: Shot[] = [
  // 0.4.0: verses found by today's spelling; a sura on repeat, its verse underlined; the
  // companion and the books from two computers ("computer" and "books" in the config)
  { name: "phone-search", path: "/#p=2", theme: "light", before: SEARCH("وجوه يومئذ"), ...PHONE },
  { name: "phone-listen", path: "/#p=3", theme: "light", before: PLAYING, ...PHONE },
  {
    name: "phone-books",
    path: "/#p=50",
    theme: "light",
    before: `document.querySelector('.tabs [data-tab="chat-pane"]').click()`,
    ...PHONE,
  },
  // 0.3.0: Hafs (run with "riwaya": "hafs" in the config): Al-Fatiha, its basmala the first verse; the settings
  // menu, the riwaya first
  { name: "phone-hafs", path: "/#p=1", theme: "light", ...PHONE },
  {
    name: "phone-settings",
    path: "/#p=50",
    theme: "light",
    before: `(async () => {
      document.getElementById("theme").click();
      await new Promise((r) => setTimeout(r, 400));
      // the scratch data folder's path: the phone's own instead
      const walk = document.createTreeWalker(document.getElementById("themes"), NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode(); t; t = walk.nextNode())
        t.textContent = t.textContent.replace(/\\/\\S+\\/themes/,"/data/user/0/io.github.sigmasd.hifz/files/themes");
    })()`,
    ...PHONE,
  },
  // 0.2.0: the Android app
  { name: "phone-mushaf", path: "/#p=50", theme: "light", ...PHONE },
  {
    name: "phone-companion",
    path: "/#p=50",
    theme: "light",
    before: `document.querySelector('.tabs [data-tab="chat-pane"]').click()`,
    ...PHONE,
  },
  { name: "phone-library", path: CITED, theme: "dark", ...PHONE },
  { name: "phone-save", path: "/#p=1", theme: "light", before: SAVE_MENU, ...PHONE },
];
const RELEASE_SHOTS: Shot[] = [
  // 0.4.0: the player on the computer
  { name: "listen", path: "/#p=50", theme: "light", before: PLAYING },
  // 0.1.9: the Tunisian mushaf style, in light and dark, the page whole in the window; its menu; Play while the
  // recitation loads
  { name: "tunisian-light", path: "/#p=50", theme: "light", before: STYLE("المصحف التونسي") },
  { name: "tunisian-dark", path: "/#p=50", theme: "dark", before: STYLE("المصحف التونسي") },
  { name: "style-menu-light", path: "/#p=50", theme: "light", before: STYLE_MENU("المصحف التونسي") },
  { name: "play-loading-light", path: "/#p=1", theme: "light", before: PLAY_LOADING },
  // 0.1.5: the library's download in the bar
  { name: "download-ring-light", path: VERSE, theme: "light", before: DOWNLOAD_RING },
  // 0.1.4: the books' own spelling offered (a library without original.db)
  { name: "original-offer-light", path: CITED, theme: "light", before: ORIGINAL_OFFER },
  // 0.1.3: the library set up from the app (run without "shamela" in the config)
  { name: "library-setup-light", path: VERSE, theme: "light", before: LIBRARY_SETUP },
  // 0.1.2: dictation set up from the microphone (run with HOME on a folder without the models)
  { name: "setup-light", path: VERSE, theme: "light", before: SET_UP_DICTATION },
  // 0.1.1: the quote marks in Arabic, and the microphone in the desktop app
  { name: "marks-light", path: VERSE, theme: "light", before: SOURCE_MARKS },
  // 0.1.0's
  { name: "companion-light", path: VERSE, theme: "light", before: CHAT_TOP },
  { name: "library-dark", path: CITED, theme: "dark", before: CHAT_TOP },
  { name: "card", path: VERSE, theme: "dark", before: CHAT_TOP, width: 1100, height: 688 }, // the blog's 880×550, ×1.25
];
const WIDTH = 1280,
  HEIGHT = 800,
  ZOOM = 2; // the page laid out at WIDTH×HEIGHT CSS px, captured at ZOOM×

const [link, out = "docs/releases/images", set = "release"] = process.argv.slice(2);
const SHOTS = set === "readme" ? README_SHOTS : set === "phone" ? PHONE_SHOTS : RELEASE_SHOTS;
if (!link?.includes("?token=")) {
  console.error("usage: electron tools/screenshots.ts '<link printed by --dev>' [out-dir] [readme]");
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
      await win.webContents.executeJavaScript(shot.before); // awaited when it's a promise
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
