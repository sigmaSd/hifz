// The page scrolled to the line being recited (app/ui/reader.ts), slowly enough for the eyes to go along with it:
// the browser's own smooth scrolling is made for someone who asked to be elsewhere, and is over too soon for
// someone reading.
//
// The page is scrolled at once, and drawn where it was, from where it slides to its place: an animation of its
// `transform` is the compositor's work, smooth on a phone whatever the page's script is doing, where scrolling it
// a little at each frame stuttered. A finger or the wheel takes over at once, from where the page is seen.

/** How long it takes: so much for each px, within these bounds. */
const MS_PER_PX = 5;
const LEAST_MS = 1100;
const MOST_MS = 2000;

export class Glide {
  #pane: HTMLElement;
  #move: { el: HTMLElement; animation: Animation } | null = null;

  constructor(pane: HTMLElement) {
    this.#pane = pane;
    for (const event of ["pointerdown", "touchstart", "wheel"])
      pane.addEventListener(event, () => this.stop(), { passive: true });
  }

  /** How much lower than its place the page is drawn now (higher: less than 0). */
  get offset(): number {
    if (!this.#move) return 0;
    const { transform } = getComputedStyle(this.#move.el);
    return transform === "none" ? 0 : new DOMMatrixReadOnly(transform).f;
  }

  /** Scrolls the pane to `top`, seen moving unless `now`; `el` is all there is in it. */
  go(el: HTMLElement, top: number, now = false): void {
    const pane = this.#pane;
    // from where it's seen; the end first (what's drawn lower makes the pane longer)
    this.stop();
    const from = pane.scrollTop;
    const to = Math.max(0, Math.min(pane.scrollHeight - pane.clientHeight, top));
    if (Math.abs(to - from) < 1) return;
    pane.scrollTop = to;
    // nor when the page isn't shown (a phone's screen off): nothing moves then
    if (now || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const shift = pane.scrollTop - from;
    const animation = el.animate([{ transform: `translateY(${shift}px)` }, { transform: "translateY(0)" }], {
      duration: Math.min(MOST_MS, Math.max(LEAST_MS, Math.abs(shift) * MS_PER_PX)),
      easing: "cubic-bezier(0.45, 0, 0.55, 1)",
    });
    this.#move = { el, animation };
    animation.onfinish = () => (this.#move = null);
  }

  /** The page stays where it's seen now. */
  stop(): void {
    if (!this.#move) return;
    const { offset } = this;
    this.#move.animation.cancel();
    this.#move = null;
    this.#pane.scrollTop -= offset;
  }
}
