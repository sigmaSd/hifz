// On a phone (a narrow screen, style.css's max-width: 760px): the bar at the bottom, in the thumb's reach, with
// study, listening, the companion and the library; the companion a sheet over the mushaf, whose top grip
// drags it bigger, smaller or away; a swipe across the page turns it; and Back (the phone's gesture, or the
// browser's) closes what's open over the mushaf before it leaves.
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
  swipe(document.getElementById("reader-pane")!, hooks.turn);
  grip(document.getElementById("sheet-grip")!, document.getElementById("chat-pane")!, hooks);
  back(hooks.layers);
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

/** A quick, mostly sideways stroke of a finger across the page turns it; scrolling, taps and the mouse don't. */
function swipe(pane: HTMLElement, turn: PhoneHooks["turn"]) {
  let start: { x: number; y: number; t: number } | null = null;
  pane.addEventListener("pointerdown", (e) => {
    start = e.pointerType === "mouse" || !isPhone() ? null : { x: e.clientX, y: e.clientY, t: e.timeStamp };
  });
  pane.addEventListener("pointercancel", () => (start = null));
  pane.addEventListener("pointerup", (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const quick = e.timeStamp - start.t < 700;
    start = null;
    if (quick && Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) turn(dx > 0 ? 1 : -1);
  });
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
