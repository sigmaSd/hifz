// On a phone (a narrow screen, style.css's max-width: 760px): the bar at the bottom, in the thumb's reach, with
// study, listening, the companion and the library; the companion a sheet over the mushaf, whose top grip
// drags it bigger, smaller or away; a swipe across the page turns it; and Back (the phone's gesture, or the
// browser's) closes what's open over the mushaf before it leaves. Full screen (the bar's button): the page alone,
// its frame left out so its words get the width; Back, or the faint button in its corner, brings the rest back.
//
// The bottom bar's study, listen and library buttons stand in for the top bar's, hidden on a phone: a press is
// theirs, and they show what those show (pressed, hidden, the count of pages due).

const PHONE = "(max-width: 760px)";

/** Something opened over the mushaf, closed by Back. */
export interface Layer {
  name: string;
  /** The element whose attributes say whether it's open. */
  el: HTMLElement;
  isOpen: () => boolean;
  close: () => void;
}

export interface PhoneHooks {
  /** A swipe: towards the right, the next page (the mushaf opens to the left); towards the left, the one before. */
  turn: (step: 1 | -1) => void;
  /** Whether there's a page that way (not past the first or the last). */
  canTurn: (step: 1 | -1) => boolean;
  layers: Layer[];
  /** The companion's sheet: shown or put away. */
  sheet: (open: boolean) => void;
  /** The sheet as tall as the screen allows, or back to its usual height. */
  sheetFull: (full: boolean) => void;
  sheetIsFull: () => boolean;
}

export const isPhone = () => matchMedia(PHONE).matches;

export function phone(hooks: PhoneHooks) {
  standIns();
  swipe(document.getElementById("reader-pane")!, document.getElementById("reader")!, hooks);
  grip(document.getElementById("sheet-grip")!, document.getElementById("chat-pane")!, hooks);
  back([...hooks.layers, fullScreen(hooks)]);
}

/** Full screen: the page alone (style.css, .immersive), and the browser's own full screen where it has one
 *  (a phone's browser hides its address bar and the phone's bars). */
function fullScreen(hooks: PhoneHooks): Layer {
  const body = document.body;
  const isOpen = () => body.classList.contains("immersive");
  const leave = () => {
    body.classList.remove("immersive");
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  document.getElementById("focus")!.addEventListener("click", () => {
    // the browser's full screen needs this very tap: asked first
    void document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {});
    // what's open over the mushaf closed, their steps out of the history, before full screen takes one
    const open = hooks.layers.filter((l) => l.isOpen());
    for (const layer of open) layer.close();
    setTimeout(() => body.classList.add("immersive"), open.length ? 150 : 0);
  });
  document.getElementById("focus-exit")!.addEventListener("click", leave);
  // the browser's full screen left by its own means (its Back, a gesture): the rest comes back too
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && isOpen()) leave();
  });
  return { name: "fullscreen", el: body, isOpen, close: leave };
}

/** The bottom bar's buttons, in the place of the top bar's (data-for: the top bar's button's id). */
function standIns() {
  for (const b of document.querySelectorAll<HTMLButtonElement>(".tabs [data-for]")) {
    const real = document.getElementById(b.dataset.for!) as HTMLButtonElement;
    b.addEventListener("click", () => real.click());
    const count = b.querySelector<HTMLElement>(".count");
    const realCount = real.querySelector<HTMLElement>(".count");
    const follow = () => {
      b.hidden = real.hidden;
      b.setAttribute("aria-pressed", real.getAttribute("aria-pressed") ?? "false");
      if (count && realCount) {
        count.hidden = realCount.hidden;
        count.textContent = realCount.textContent;
      }
    };
    new MutationObserver(follow).observe(real, {
      attributes: true,
      subtree: true,
      childList: true,
      characterData: true,
    });
    follow();
  }
}

/** A finger moving sideways across the page carries it along; let go far or fast enough, it slides away and the
 *  next comes in from the other side, else it goes back. Scrolling up and down stays the browser's
 *  (touch-action: pan-y); the mouse doesn't swipe. */
function swipe(pane: HTMLElement, page: HTMLElement, hooks: PhoneHooks) {
  let start: { x: number; y: number; t: number } | null = null;
  let sideways = false;
  let dx = 0;
  let busy = false;
  const slide = (from: number, to: number, ms: number) =>
    page.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], {
      duration: ms,
      easing: "cubic-bezier(0.2, 0.7, 0.3, 1)",
    }).finished;
  pane.addEventListener("pointerdown", (e) => {
    if (busy || e.pointerType === "mouse" || !isPhone()) return;
    start = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    sideways = false;
    dx = 0;
  });
  pane.addEventListener("pointermove", (e) => {
    if (!start) return;
    const x = e.clientX - start.x;
    const y = e.clientY - start.y;
    if (!sideways) {
      if (Math.abs(x) < 10 && Math.abs(y) < 10) return;
      if (Math.abs(x) <= Math.abs(y)) return void (start = null); // scrolling
      sideways = true;
      try {
        pane.setPointerCapture(e.pointerId); // the finger may leave the page and still carry it
      } catch {
        // not a pointer the page knows (it's gone already): the move goes on without
      }
    }
    const step = x > 0 ? 1 : -1;
    dx = hooks.canTurn(step) ? x : x / 4; // past the first or the last page: it resists
    page.style.transform = `translateX(${dx}px)`;
  });
  const end = async (e: PointerEvent) => {
    if (!start || !sideways) return void (start = null);
    const fast = Math.abs(dx) / Math.max(1, e.timeStamp - start.t) > 0.4; // px/ms: a flick
    start = null;
    const step = dx > 0 ? 1 : -1;
    const width = pane.clientWidth;
    busy = true;
    page.style.removeProperty("transform");
    try {
      if (hooks.canTurn(step) && (Math.abs(dx) > width / 4 || (fast && Math.abs(dx) > 30))) {
        await slide(dx, step * width, 160);
        hooks.turn(step);
        await slide(-step * width, 0, 220);
      } else await slide(dx, 0, 180);
    } finally {
      busy = false;
    }
  };
  pane.addEventListener("pointerup", (e) => void end(e));
  pane.addEventListener("pointercancel", (e) => void end(e));
}

/** The sheet's grip: dragged up, the sheet takes the screen; down, it goes back to its height, or away; a tap
 *  switches between the two heights. */
function grip(handle: HTMLElement, sheet: HTMLElement, hooks: PhoneHooks) {
  let start: { y: number; height: number } | null = null;
  let moved = 0;
  handle.addEventListener("pointerdown", (e) => {
    start = { y: e.clientY, height: sheet.getBoundingClientRect().height };
    moved = 0;
    handle.setPointerCapture(e.pointerId);
    sheet.classList.add("dragging");
  });
  handle.addEventListener("pointermove", (e) => {
    if (!start) return;
    moved = start.y - e.clientY; // up: bigger
    sheet.style.height = `${Math.max(0, start.height + moved)}px`;
  });
  const end = () => {
    if (!start) return;
    const height = start.height + moved;
    start = null;
    sheet.classList.remove("dragging");
    sheet.style.removeProperty("height");
    if (Math.abs(moved) < 8) return hooks.sheetFull(!hooks.sheetIsFull()); // a tap
    const usual = innerHeight * 0.6;
    if (height < usual * 0.6) {
      hooks.sheetFull(false);
      hooks.sheet(false);
    } else hooks.sheetFull(height > usual * 1.2);
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
}

/** Each layer opened on a phone gets a step in the history, so Back closes it (the latest first); one closed
 *  otherwise takes its step back out. */
function back(layers: Layer[]) {
  const open: string[] = [];
  let skip = 0; // our own history.back()s, not the reader's Back
  const was = new Map(layers.map((l) => [l.name, l.isOpen()]));
  // a step left from before a reload: nothing it would close is open now
  if ((history.state as { hifzLayer?: string } | null)?.hifzLayer) history.replaceState(null, "");
  const changed = (layer: Layer) => {
    const now = layer.isOpen();
    if (now === was.get(layer.name)) return;
    was.set(layer.name, now);
    if (!isPhone()) return;
    if (now) {
      open.push(layer.name);
      history.pushState({ hifzLayer: layer.name }, "");
    } else {
      const k = open.lastIndexOf(layer.name);
      if (k < 0) return;
      open.splice(k, 1);
      if ((history.state as { hifzLayer?: string } | null)?.hifzLayer === layer.name) {
        skip++;
        history.back();
      }
    }
  };
  for (const layer of layers)
    new MutationObserver(() => changed(layer)).observe(layer.el, {
      attributes: true,
      attributeFilter: ["hidden", "class"],
    });
  addEventListener("popstate", () => {
    if (skip) return void skip--;
    const name = open.pop();
    const layer = layers.find((l) => l.name === name);
    if (!layer?.isOpen()) return;
    was.set(layer.name, false); // closed by Back: its step is gone already
    layer.close();
  });
}
