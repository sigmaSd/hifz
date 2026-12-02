// hifz's window in Electron (as Tandem's and MedStation's): our own title bar (the page's top bar, .bar, with
// the window's buttons drawn over its end), locked down (no Node in the page, Chromium's sandbox, navigation
// only within hifz's server, other links in the system browser), and its size and position remembered
// (userData/window.json).

import { app, BrowserWindow, nativeTheme, screen, shell } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { contextMenu } from "./menu.ts";

/**
 * No system title bar: the page's top bar takes its place (dragged to move the window: app/ui/style.css .bar),
 * with the window's buttons drawn over its right end in the bar's colours (--panel, --text). macOS keeps its
 * own buttons, on the left.
 */
const TOPBAR_HEIGHT = 58; // the bar (two lines in its place button) without its bottom line, left visible under the buttons
const titleBar = () =>
  nativeTheme.shouldUseDarkColors
    ? { color: "#1b1f1c", symbolColor: "#e6e8e3", height: TOPBAR_HEIGHT }
    : { color: "#fffdf8", symbolColor: "#1f2421", height: TOPBAR_HEIGHT };

/** The page's --bg, behind it while it loads: no flash. */
export const background = () => (nativeTheme.shouldUseDarkColors ? "#141714" : "#f6f4ee");

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized?: boolean;
}

const placeFile = () => join(app.getPath("userData"), "window.json");

/** Where the window was last time, if that's still on a screen. */
function lastPlace(): Place | undefined {
  let p: Place;
  try {
    p = JSON.parse(readFileSync(placeFile(), "utf8")) as Place;
  } catch {
    return undefined; // first start
  }
  const area = screen.getDisplayMatching(p).workArea;
  const visible =
    p.x < area.x + area.width - 100 &&
    p.x + p.width > area.x + 100 &&
    p.y >= area.y - 20 &&
    p.y < area.y + area.height - 100;
  return visible ? p : undefined;
}

function remember(win: BrowserWindow) {
  try {
    writeFileSync(placeFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
  } catch {
    /* not worth failing for */
  }
}

let themed: BrowserWindow | null = null;
nativeTheme.on("updated", () => {
  // light ↔ dark: the window's buttons follow the top bar
  if (!themed || themed.isDestroyed()) return;
  themed.setBackgroundColor(background());
  if (process.platform !== "darwin") themed.setTitleBarOverlay(titleBar());
});

/** The main window, showing the server's page. */
export function openWindow(origin: string, icon: string): BrowserWindow {
  const place = lastPlace();
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    ...(place ? { x: place.x, y: place.y, width: place.width, height: place.height } : {}),
    minWidth: 420,
    minHeight: 480,
    title: "Hifz",
    icon,
    show: false,
    backgroundColor: background(),
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    ...(process.platform === "darwin" ? {} : { titleBarOverlay: titleBar() }),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  themed = win;
  if (place?.maximized) win.maximize();
  win.once("ready-to-show", () => win.show());

  let timer: ReturnType<typeof setTimeout> | undefined;
  const keep = () => {
    clearTimeout(timer);
    timer = setTimeout(() => !win.isDestroyed() && remember(win), 500);
  };
  for (const ev of ["resize", "move", "maximize", "unmaximize"] as const) win.on(ev as "resize", keep);

  const wc = win.webContents;
  const ours = (url: string) => url === origin || url.startsWith(`${origin}/`);
  const external = (url: string) => /^https?:\/\//.test(url) && void shell.openExternal(url);
  wc.setWindowOpenHandler(({ url }) => {
    if (!ours(url)) external(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (e, url) => {
    if (ours(url)) return;
    e.preventDefault(); // a dropped file, a link: never in place of the page
    external(url);
  });
  wc.on("context-menu", (_e, params) => {
    // in the page's language (Arabic, or English when chosen)
    void wc
      .executeJavaScript("document.documentElement.lang")
      .catch(() => "ar")
      .then((lang: string) => contextMenu(params, lang)?.popup({ window: win }));
  });
  void win.loadURL(`${origin}/`);
  return win;
}
