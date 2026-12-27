// On a phone (a narrow screen, style.css's max-width: 760px): the bar at the bottom, in the thumb's reach, with
// study, listening, the companion and the library; the companion a sheet over the mushaf, whose top grip
// drags it bigger, smaller or away; a swipe across the page turns it; and Back (the phone's gesture, or the
// browser's) closes what's open over the mushaf before it leaves.
//
// The bottom bar's study, listen and library buttons stand in for the top bar's, hidden on a phone: a press is
// theirs, and they show what those show (pressed, hidden, the count of pages due).

export const PHONE = "(max-width: 760px)";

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
  /** The page that way drawn in `box` (in the document, as wide as the reader), as the reader would show it;
   *  returns how far down it would be scrolled. */
  beside: (step: 1 | -1, box: HTMLElement) => number;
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
  back(hooks.layers);
  uncover(document.getElementById("reader")!, document.getElementById("chat-pane")!);
}

/**
 * The verse the companion is talking about (the one selected, or the ones it opened) kept in sight above its
 * sheet: the page moved up as far as that needs, its top kept on the screen, and back down when the sheet
 * goes. `translate`, not `transform`: the swipe moves the page with that.
 */
function uncover(page: HTMLElement, sheet: HTMLElement) {
  let shift = 0;
  const place = () => {
    // not while the sheet is dragged: the page would jump at every move; where it's let go
    if (sheet.classList.contains("dragging")) return;
    const open =
      isPhone() && sheet.classList.contains("active") && !document.body.classList.contains("chat-max");
    const verses = open ? [...page.querySelectorAll<HTMLElement>(".v.selected, .v.focus")] : [];
    let next = 0;
    // where the page is now, mid-move included (its translate is animated): what to take back off each
    // position to have it unmoved
    const now = -(Number(getComputedStyle(page).translate.split(" ")[1]?.replace("px", "")) || 0);
    if (verses.length > 0) {
      const tabs = document.querySelector<HTMLElement>(".tabs")?.offsetHeight ?? 0;
      const sheetTop = innerHeight - tabs - sheet.offsetHeight;
      const rects = verses.flatMap((v) => [...v.getClientRects()]);
      // where they'd be unmoved
      const top = Math.min(...rects.map((r) => r.top)) + now;
      const bottom = Math.max(...rects.map((r) => r.bottom)) + now;
      const paneTop = page.parentElement!.getBoundingClientRect().top;
      next = Math.max(0, Math.min(bottom - (sheetTop - 12), top - paneTop - 4));
    }
    if (next === shift) return;
    shift = next;
    page.style.translate = shift ? `0 ${-shift}px` : "";
  };
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      place();
    });
  };
  // the sheet opened, closed, dragged or made full; the page drawn again (a verse selected, another page)
  new MutationObserver(later).observe(sheet, { attributes: true, attributeFilter: ["class", "style"] });
  new MutationObserver(later).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  new MutationObserver(later).observe(page, { childList: true, subtree: true, attributeFilter: ["class"] });
  // again once the sheet, or the page, has stopped moving: measured mid-move, the sheet's height isn't its own yet
  sheet.addEventListener("transitionend", later);
  page.addEventListener("transitionend", later);
  addEventListener("resize", later);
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

/** A finger moving sideways carries the page along, with the next one beside it (to its left, the mushaf
 *  opening to the left) or the one before (to its right). Let go far or fast enough, the two go on at the
 *  finger's speed until the other has the place; else they go back. Scrolling up and down stays the browser's
 *  (touch-action: pan-y); the mouse doesn't swipe. */
function swipe(pane: HTMLElement, page: HTMLElement, hooks: PhoneHooks) {
  let start: { x: number; y: number; t: number } | null = null;
  let sideways = false;
  let dx = 0;
  let speed = 0; // px/ms, of the last move
  let last = { x: 0, t: 0 };
  let busy = false;
  let side: { box: HTMLElement; step: 1 | -1 } | null = null;

  /** The page that way, drawn beside the shown one (none past the first or the last). */
  const place = (step: 1 | -1) => {
    if (side?.step === step) return;
    side?.box.remove();
    side = null;
    if (!hooks.canTurn(step)) return;
    const box = page.cloneNode(false) as HTMLElement; // the reader's own classes and room (--room)
    box.removeAttribute("id");
    box.ariaHidden = "true";
    box.classList.add("beside");
    box.style.left = `${page.offsetLeft - step * page.offsetWidth}px`;
    box.style.width = `${page.offsetWidth}px`;
    pane.append(box);
    // at the height it will have once turned to, the page shown being scrolled or not
    const top = Math.min(hooks.beside(step, box), Math.max(0, box.offsetHeight - pane.clientHeight));
    box.style.top = `${page.offsetTop + pane.scrollTop - top}px`;
    side = { box, step };
  };
  const both = () => [page, ...(side ? [side.box] : [])];
  const moveTo = (x: number) => {
    for (const el of both()) el.style.transform = `translateX(${x}px)`;
  };
  const slide = (from: number, to: number, ms: number) =>
    Promise.all(
      both().map(
        (el) =>
          el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], {
            duration: ms,
            easing: "cubic-bezier(0.25, 1, 0.5, 1)",
            fill: "forwards",
          }).finished,
      ),
    );
  const clear = () => {
    for (const el of both()) {
      for (const a of el.getAnimations()) a.cancel();
      el.style.removeProperty("transform");
    }
    side?.box.remove();
    side = null;
  };

  pane.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || !isPhone()) return;
    // the page before still sliding into its place: there at once (pages can be turned one swipe after another)
    if (busy) for (const el of both()) for (const a of el.getAnimations()) a.finish();
    start = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    last = { x: e.clientX, t: e.timeStamp };
    sideways = false;
    dx = speed = 0;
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
    if (e.timeStamp > last.t) speed = (e.clientX - last.x) / (e.timeStamp - last.t);
    last = { x: e.clientX, t: e.timeStamp };
    const step = x > 0 ? 1 : -1;
    place(step);
    dx = side ? x : x / 4; // past the first or the last page: it resists
    moveTo(dx);
  });
  const end = async () => {
    if (!start || !sideways) return void (start = null);
    start = null;
    const step = dx > 0 ? 1 : -1;
    const width = page.offsetWidth;
    const flick = Math.abs(speed) > 0.3 && Math.sign(speed) === step;
    busy = true;
    try {
      if (side && (Math.abs(dx) > width / 3 || flick)) {
        // on at the finger's speed (a slow release: quick still), the other page taking the place
        const ms = Math.min(220, Math.max(90, (width - Math.abs(dx)) / Math.max(Math.abs(speed), 1.5)));
        await slide(dx, step * width, ms);
        hooks.turn(step); // the same page, drawn in the reader's place: nothing moves
      } else await slide(dx, 0, 160);
    } finally {
      clear();
      busy = false;
    }
  };
  pane.addEventListener("pointerup", () => void end());
  pane.addEventListener("pointercancel", () => void end());
}

/** The sheet's settling, until it's done. */
let settling: Animation | null = null;

/**
 * The sheet goes from where it is to where `change` puts it (another height, or away). Moved there, not made
 * taller or shorter frame by frame, which laid the whole chat out each time: it has the taller of its two heights
 * meanwhile, what's too much of it under the screen's edge.
 */
export function settleSheet(sheet: HTMLElement, change: () => void) {
  // within another's change (the chat's maximize event, from a grip let go): that one settles it
  if (sheet.classList.contains("settling") || !isPhone()) return change();
  const shown = () => sheet.classList.contains("active");
  const from = shown() ? sheet.getBoundingClientRect() : null;
  settling?.cancel();
  sheet.classList.add("settling"); // without the stylesheet's transitions
  sheet.style.removeProperty("height");
  sheet.style.removeProperty("transform");
  change();
  const to = sheet.getBoundingClientRect();
  sheet.classList.remove("dragging");
  const done = () => {
    settling = null;
    sheet.style.removeProperty("height");
    sheet.style.removeProperty("visibility");
    sheet.getBoundingClientRect(); // in its place before its transitions are back
    sheet.classList.remove("settling");
  };
  if (!from || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
  const bottom = innerHeight - parseFloat(getComputedStyle(sheet).bottom);
  const height = Math.max(from.height, to.height);
  // how far down, for its top to be at `top`
  const down = (top: number) => `translateY(${top - (bottom - height)}px)`;
  sheet.style.height = `${height}px`;
  sheet.style.visibility = "visible";
  settling = sheet.animate(
    [{ transform: down(from.top) }, { transform: down(shown() ? to.top : innerHeight) }],
    {
      duration: 250,
      easing: "ease",
    },
  );
  settling.onfinish = done;
}

/**
 * The sheet's grip: dragged up, the sheet takes the screen; down, it goes back to its height, or away; a tap
 * switches between the two heights. The line under it (which computer) and the chat's own head drag it too, once
 * the finger has moved (a tap there is still a tap on what's there).
 *
 * While dragged, the sheet is as tall as it can be and moved down by what it isn't (`transform`): moving it is
 * then the compositor's work, where changing its height laid the whole chat out again at every move, which
 * lagged. Let go, it settles the same way (settleSheet).
 */
function grip(handle: HTMLElement, sheet: HTMLElement, hooks: PhoneHooks) {
  let start: { y: number; height: number; full: number; fromGrip: boolean } | null = null;
  let moved = 0;
  let dragging = false;
  /** Where a drag may start: the grip, or a part of the head that isn't a button or a field. */
  const draggable = (e: PointerEvent) => {
    const path = e.composedPath() as Element[];
    if (path.includes(handle)) return "grip";
    for (const node of path) {
      if (!(node instanceof Element)) continue;
      if (node.matches("button, a, input, select, textarea, [role=button]")) return null;
      if (node.matches(".companion-from, [part~=head]")) return "head";
      if (node === sheet) return null;
    }
    return null;
  };
  const follow = () => {
    const height = Math.min(start!.full, Math.max(0, start!.height + moved));
    sheet.style.transform = `translateY(${start!.full - height}px)`;
  };
  sheet.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const from = draggable(e);
    if (!from) return;
    const rect = sheet.getBoundingClientRect();
    // as tall as it goes: up to the screen's top
    start = { y: e.clientY, height: rect.height, full: rect.bottom, fromGrip: from === "grip" };
    moved = 0;
    dragging = false;
    if (from === "grip") begin(e.pointerId);
  });
  const begin = (pointer: number) => {
    dragging = true;
    try {
      sheet.setPointerCapture(pointer); // the finger may leave the sheet and still carry it
    } catch {
      // the pointer's gone already
    }
    sheet.classList.add("dragging");
    sheet.style.height = `${start!.full}px`;
    follow();
  };
  sheet.addEventListener("pointermove", (e) => {
    if (!start) return;
    moved = start.y - e.clientY; // up: bigger
    if (!dragging) {
      if (Math.abs(moved) < 8) return;
      begin(e.pointerId);
    }
    follow();
  });
  const end = (e: PointerEvent) => {
    if (!start) return;
    const { height, fromGrip } = start;
    const was = dragging;
    start = null;
    dragging = false;
    if (!was) return;
    e.preventDefault();
    const now = height + moved;
    const usual = innerHeight * 0.6;
    settleSheet(sheet, () => {
      if (Math.abs(moved) < 8) {
        if (fromGrip) hooks.sheetFull(!hooks.sheetIsFull()); // a tap on the grip
      } else if (now < usual * 0.6) {
        hooks.sheetFull(false);
        hooks.sheet(false);
      } else hooks.sheetFull(now > usual * 1.2);
    });
  };
  sheet.addEventListener("pointerup", end);
  sheet.addEventListener("pointercancel", end);
  // a drag that started on the head isn't a click on it as well (the click comes right after the pointerup)
  let quietUntil = 0;
  sheet.addEventListener(
    "pointerup",
    () => {
      if (dragging) quietUntil = performance.now() + 400;
    },
    true,
  );
  sheet.addEventListener(
    "click",
    (e) => {
      if (performance.now() < quietUntil) {
        quietUntil = 0;
        e.stopPropagation();
        e.preventDefault();
      }
    },
    true,
  );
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
