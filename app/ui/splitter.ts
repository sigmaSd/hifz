// The handle between the mushaf and the companion: drag it (or focus it and use the arrow keys) to give the
// chat more or less room; double-click it for the usual split again. The width is kept in the browser. On a
// phone there's one pane at a time, and no handle.

const KEY = "hifz.chat-width";
/** Neither pane gets narrower than this. */
const MIN_CHAT = 300;
const MIN_READER = 360;
const STEP = 32;

export function splitter(handle: HTMLElement, split: HTMLElement): void {
  let width: number | null = null;
  try {
    const kept = Number(localStorage.getItem(KEY));
    if (kept > 0) width = kept;
  } catch {
    // storage blocked: the usual split
  }

  const apply = (wanted: number | null, save: boolean) => {
    if (wanted === null) {
      width = null;
      split.style.removeProperty("--chat-width");
    } else {
      const max = split.clientWidth - MIN_READER - handle.offsetWidth;
      width = Math.round(Math.max(MIN_CHAT, Math.min(max, wanted)));
      split.style.setProperty("--chat-width", `${width}px`);
    }
    handle.setAttribute("aria-valuenow", String(width ?? Math.round(chatWidth())));
    if (!save) return;
    kept = width;
    try {
      if (width === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, String(width));
    } catch {
      // storage blocked: this visit only
    }
  };
  // the chat's width now (the last column)
  // the chat is on the end side: the right in a left-to-right page, the left in a right-to-left one (Arabic)
  const rtl = () => getComputedStyle(split).direction === "rtl";
  const chatWidth = () => {
    const box = split.getBoundingClientRect();
    const bar = handle.getBoundingClientRect();
    return rtl() ? bar.left - box.left : box.right - bar.right;
  };

  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    document.body.classList.add("resizing");
    const move = (e: PointerEvent) =>
      apply(
        rtl()
          ? e.clientX - split.getBoundingClientRect().left - handle.offsetWidth / 2
          : split.getBoundingClientRect().right - e.clientX - handle.offsetWidth / 2,
        false,
      );
    const done = () => {
      handle.removeEventListener("pointermove", move);
      document.body.classList.remove("resizing");
      apply(width, true);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", done, { once: true });
    handle.addEventListener("pointercancel", done, { once: true });
  });
  handle.addEventListener("dblclick", () => apply(null, true));
  handle.addEventListener("keydown", (event) => {
    // the chat is on the right: the left arrow widens it
    // the arrow pointing at the mushaf widens the chat
    const toward = rtl() ? "ArrowRight" : "ArrowLeft";
    const away = rtl() ? "ArrowLeft" : "ArrowRight";
    const delta = event.key === toward ? STEP : event.key === away ? -STEP : 0;
    if (!delta) return;
    event.preventDefault();
    apply((width ?? chatWidth()) + delta, true);
  });
  // a narrower window: the kept width shrinks to fit (not saved: it comes back when the window grows)
  let kept = width;
  window.addEventListener("resize", () => {
    if (width !== null) apply(kept ?? width, false);
  });
  handle.setAttribute("aria-valuemin", String(MIN_CHAT));
  apply(width, false);
}
