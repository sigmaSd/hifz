// In the desktop app (shell/electron/), the window is an app, not a web page: no browser context menu (Reload,
// Inspect…) outside text fields and selections, where right-click keeps copy and paste (shell/electron/menu.ts),
// and a file dropped on it never replaces the page. And its updates: a notice when a new version is ready
// ("Restart to update") or, for a .rpm or .deb, out (a button to download it). In a browser, nothing: the
// server has no /desktop/ routes there.

import { t } from "./i18n.ts";

type Update = { version: string; ready?: string; out?: string };

const HOUR = 60 * 60 * 1000;

async function ask(): Promise<Update | null> {
  try {
    const response = await fetch("/desktop/update");
    return response.ok ? ((await response.json()) as Update) : null;
  } catch {
    return null;
  }
}

/** Sets the page up as the desktop app's, if it is: `notice` shows its updates. */
export async function desktopPage(notice: HTMLElement): Promise<void> {
  const first = await ask();
  if (!first) return;
  document.documentElement.classList.add("desktop");
  document.addEventListener("contextmenu", (e) => {
    const field = (e.target as Element).closest?.("input, textarea, [contenteditable]");
    if (!field && !document.getSelection()?.toString().trim()) e.preventDefault();
  });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => e.preventDefault());

  let dismissed = "";
  const show = (update: Update) => {
    const version = update.ready ?? update.out;
    if (!version || version === dismissed) return;
    const text = document.createElement("span");
    text.textContent = t(update.ready ? "updateReady" : "updateOut", { version });
    const act = document.createElement("button");
    act.className = "primary";
    act.textContent = t(update.ready ? "restartToUpdate" : "download");
    act.addEventListener("click", () => {
      void fetch(`/desktop/update/${update.ready ? "install" : "download"}`, { method: "POST" });
    });
    const later = document.createElement("button");
    later.className = "ghost";
    later.textContent = t("later");
    later.addEventListener("click", () => {
      dismissed = version;
      notice.hidden = true;
    });
    notice.replaceChildren(text, act, later);
    notice.hidden = false;
  };
  show(first);
  // a version found later (checked at launch, then daily): seen within the hour
  setInterval(() => void ask().then((update) => update && show(update)), HOUR);
}
