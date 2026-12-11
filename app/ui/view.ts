// Where the last visit left off, so Hifz opens as it was closed: the mushaf's test mode, the verse selected and
// the verses revealed, how far down the page it was scrolled, and what was open with it (the Library in its
// place, the Study drawer and its tab, the player, the chat maximised; on a phone, the tab shown). The rest keeps
// itself: the page (app/ui/reader.ts), the Library's book and page, the chat (the panel reopens the last one),
// the window's place (shell/electron/windows.ts).
//
// Kept as it changes (after any click or key, the reader's changes, the scrolling) and as the page goes away.

import type { TestMode } from "../../src/companion.ts";
import type { Tab } from "./study.ts";

const KEY = "hifz.view";

export type View = {
  mode: TestMode;
  selected: number | null;
  revealed: number[];
  scroll: number;
  library: boolean;
  study: Tab | null;
  player: boolean;
  chatMaximized: boolean;
  /** The phone's tab: "reader-pane" or "chat-pane". */
  tab: string;
};

const MODES: TestMode[] = ["show", "first_word", "hidden"];
const TABS: Tab[] = ["today", "page", "mistakes"];
const index = (n: unknown) => (Number.isInteger(n) && (n as number) >= 0 ? (n as number) : null);

/** The view the last visit left, or null (the first, or storage blocked); anything not as written, left out. */
export function savedView(): View | null {
  let kept: Partial<Record<keyof View, unknown>>;
  try {
    kept = JSON.parse(localStorage.getItem(KEY) ?? "null") ?? null;
  } catch {
    return null;
  }
  if (!kept || typeof kept !== "object") return null;
  return {
    mode: MODES.includes(kept.mode as TestMode) ? (kept.mode as TestMode) : "show",
    selected: index(kept.selected),
    revealed: Array.isArray(kept.revealed) ? kept.revealed.map(index).filter((i) => i !== null) : [],
    scroll: index(kept.scroll) ?? 0,
    library: kept.library === true,
    study: TABS.includes(kept.study as Tab) ? (kept.study as Tab) : null,
    player: kept.player === true,
    chatMaximized: kept.chatMaximized === true,
    tab: kept.tab === "chat-pane" ? "chat-pane" : "reader-pane",
  };
}

/** Keeps the view `read` gives as it changes; returns what to call when something else changed it. */
export function keepView(read: () => View, scroller: HTMLElement): () => void {
  const write = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(read()));
    } catch {
      // storage blocked: the next visit starts afresh
    }
  };
  let queued = false;
  // after the click or key has done its work: once, however many changes it made
  const changed = () => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      write();
    }, 250);
  };
  document.addEventListener("click", changed, true);
  document.addEventListener("keydown", changed, true);
  scroller.addEventListener("scroll", changed, { passive: true });
  window.addEventListener("pagehide", write);
  document.addEventListener("visibilitychange", () => document.hidden && write());
  return changed;
}
