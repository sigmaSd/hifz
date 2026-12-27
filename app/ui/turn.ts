// The page turned while it follows a recitation (app/ui/reader.ts): the one read slides away and the next comes in
// beside it, the way a finger's swipe carries them (app/ui/phone.ts), so that the eye keeps its place in the book.
// The reader is on the new page from the start, whatever is seen of the way there: a press, a finger or another
// turn just ends the movement.

const TURN_MS = 420;

export class PageTurn {
  #pane: HTMLElement;
  #el: HTMLElement;
  #end: () => void = () => {};

  /** `el`, in `pane`, is where the reader shows its page. */
  constructor(pane: HTMLElement, el: HTMLElement) {
    this.#pane = pane;
    this.#el = el;
    pane.addEventListener("pointerdown", () => this.stop());
  }

  /** The page just shown comes in the place of `old`, which was: from the left for the next one (`step` 1; the
   *  mushaf opens to the left). `top`: how far down the old one was scrolled. */
  play(old: HTMLElement, step: 1 | -1, top: number): void {
    this.stop();
    if (document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const width = this.#pane.clientWidth;
    if (width === 0) return; // the library or the chat has the whole width
    const box = this.#el.cloneNode(false) as HTMLElement; // the reader's own classes and room (--room)
    box.removeAttribute("id");
    box.ariaHidden = "true";
    box.classList.add("beside");
    box.style.left = `${this.#el.offsetLeft}px`;
    box.style.top = `${this.#el.offsetTop - top + this.#pane.scrollTop}px`;
    box.style.width = `${this.#el.offsetWidth}px`;
    box.append(old);
    this.#pane.append(box);
    const slide = (el: HTMLElement, from: number, to: number) =>
      el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], {
        duration: TURN_MS,
        easing: "cubic-bezier(0.4, 0, 0.2, 1)",
        fill: "both",
      });
    const moves = [slide(this.#el, -step * width, 0), slide(box, 0, step * width)];
    this.#end = () => {
      this.#end = () => {};
      for (const move of moves) move.cancel();
      box.remove();
    };
    const end = this.#end;
    // stopped before: it ended then
    void Promise.all(moves.map((move) => move.finished)).then(
      () => this.#end === end && end(),
      () => {},
    );
  }

  stop(): void {
    this.#end();
  }
}
