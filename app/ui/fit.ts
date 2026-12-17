// The mushaf page fitted to the reader's pane, read whole without scrolling (the default), or at its full size,
// scrolled: chosen in the mushaf style menu (app/ui/themes.ts), kept in the browser.
//
// Fitting scales the page's words with CSS zoom (--fit: style.css), not its frames, borders or margins, which keep
// their size from page to page. Each printed line stays one line, its width in the text's size (--line-width), so
// the page grows with its text, until it's as tall or as wide as the pane allows (bigger than full size too, on
// a big screen). Every page gets the same size, worked out from a page with a sura's heading (the first after
// the opening two) whenever the pane, the style or the fonts change: turning pages, the text keeps its size, as
// a page's 15 rows are all as tall as a line of verses, a heading taking one (style.css). Should a page still be
// taller than the room (a style whose heading doesn't fit its row), it gets a little smaller. Where the
// reference would need text smaller than MIN_TEXT px (a phone, a small window), pages aren't fitted: full size,
// scrolled. At full size the page keeps its printed lines where they fit across the pane ("printed": style.css),
// else they flow as one text (a phone).
//
// Measuring draws the reference page in the reader's own place and puts the shown page back in the same task:
// nothing is painted in between, and it's measured with the very width, style and fonts it will be shown with.

import { joins, share } from "./kashida.ts";
import type { MushafReader } from "./reader.ts";

/** The stroke a join is drawn longer with (tatweel). */
const KASHIDA = "\u0640";

const element = (tag: string, className: string, text: string) => {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  el.ariaHidden = "true";
  return el;
};

export type PageSize = "fit" | "scroll";

/** Whether a text field has the focus (inside the chat panel's shadow root too). */
function typing(): boolean {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el as HTMLElement | null)?.isContentEditable === true
  );
}

const KEY = "hifz.page-size";
/** The smallest the verses' text may get, in CSS px: smaller on a phone, held close to the eyes, where the
 *  printed page fitted to the screen's width is what a mushaf app shows. */
const MIN_TEXT = 18;
const MIN_TEXT_PHONE = 12;
const phone = matchMedia("(max-width: 760px)");
/** A printed line narrower than this share of the column is centred, not drawn out to its edges: the last
 *  suras' short verses (8.5em at most, in the 22em column; the next shortest lines, drawn out, are 10.3em). */
const SHORT = 0.43;
/** The most a line's spaces may narrow, in em, before its words get smaller (a narrower space shows; a percent
 *  or two smaller words don't). */
const TIGHTEST = 0.02;
/** The most a line's spaces may grow, in em: the rest of the room its joins drawn longer take up. */
const WIDEST_SPACE = 0.1;
/** How much bigger than full size the words may get, where the room allows (a big screen). */
const MOST = 1.4;

const saved = (): PageSize => {
  try {
    return localStorage.getItem(KEY) === "scroll" ? "scroll" : "fit";
  } catch {
    return "fit";
  }
};

export class PageFit {
  #reader: MushafReader;
  #pane: HTMLElement;
  #el: HTMLElement;
  #mode: PageSize = saved();
  /** The zoom every page gets; 0 when pages aren't fitted. */
  #steady = 0;
  /** Each page's zoom, once worked out: the steady one, or a page's own when it's taller than the reference. */
  #zooms = new Map<number, number>();
  #size = "";
  #queued = false;

  constructor(reader: MushafReader, pane: HTMLElement, el: HTMLElement) {
    this.#reader = reader;
    this.#pane = pane;
    this.#el = el;
    reader.onChange(() => this.#apply());
    // the window, the chat's width, the player's row: measured again (only when the size did change: measuring
    // can show or hide the scrollbar, which the observer sees too)
    new ResizeObserver(() => {
      const size = `${this.#pane.clientWidth}×${this.#pane.clientHeight}`;
      if (size === this.#size) return;
      // a phone's keyboard, out while something is typed: the window gets shorter for a moment, the page keeps
      // its size (fitted again, it would shrink behind the keyboard and grow back after)
      const [width, height] = this.#size.split("×").map(Number);
      if (typing() && this.#pane.clientWidth === width && this.#pane.clientHeight < height!) return;
      this.refresh();
    }).observe(pane);
    // the mushaf's font, loaded after the first page is drawn (and should it have loaded before this listens, once
    // the fonts are ready: a page measured in a stand-in font would stay unfitted)
    document.fonts.addEventListener("loadingdone", () => this.refresh());
    void document.fonts.ready.then(() => this.refresh());
  }

  get mode(): PageSize {
    return this.#mode;
  }

  set(mode: PageSize) {
    this.#mode = mode;
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      // storage blocked: this visit only
    }
    this.refresh();
  }

  /** Measured again, at the next frame (several changes at once: once). */
  refresh() {
    if (this.#queued) return;
    this.#queued = true;
    requestAnimationFrame(() => {
      this.#queued = false;
      this.#measure();
      this.#apply();
    });
  }

  /** The room for the page: the pane, less the reader's own margins (as they are when fitted: style.css). */
  #room(): number {
    const style = getComputedStyle(this.#el);
    return this.#pane.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  }

  #width(): number {
    const style = getComputedStyle(this.#el);
    return this.#el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  }

  /** The first page with a sura's heading after the opening two (Al Imran's first). */
  #reference = 0;
  #headed(): number {
    const lines = this.#reader.quran.data.lines;
    return (this.#reference ||=
      lines.findIndex((page, k) => k >= 2 && page.some((l) => typeof l === "object" && !Array.isArray(l))) +
      1);
  }

  /** The largest zoom, from MOST down to `least`, at which `page` (in the reader) is no taller than `room` nor
   *  wider than the column; 0 if none. */
  #zoomFor(page: HTMLElement, room: number, least: number): number {
    const width = this.#width();
    const fits = (zoom: number) => {
      page.style.setProperty("--fit", String(zoom));
      const box = page.getBoundingClientRect();
      return box.height <= room && box.width <= width + 0.5;
    };
    if (fits(MOST)) return MOST;
    if (!fits(least)) return 0;
    let low = least,
      high = MOST;
    for (let i = 0; i < 8; i++) {
      const mid = (low + high) / 2;
      if (fits(mid)) low = mid;
      else high = mid;
    }
    return Math.floor(low * 200) / 200;
  }

  #least(): number {
    return Math.min(
      1,
      (phone.matches ? MIN_TEXT_PHONE : MIN_TEXT) / parseFloat(getComputedStyle(this.#el).fontSize),
    );
  }

  #measure() {
    this.#zooms.clear();
    this.#steady = 0;
    // hidden (the library in its place): measured when it's back
    if (this.#pane.hidden || this.#pane.clientHeight === 0) {
      this.#pane.classList.remove("fitted", "printed");
      return;
    }
    const top = this.#pane.scrollTop;
    const shown = [...this.#el.childNodes];
    this.#pane.classList.add("printed");
    // a fitted page is as tall as the room (style.css: its frame doesn't move from page to page): measured
    // without, then the new room
    this.#el.style.removeProperty("--room");
    const reference = this.#reader.draw(this.#headed());
    this.#el.replaceChildren(reference);
    if (this.#mode === "fit") {
      this.#pane.classList.add("fitted"); // its margins, measured with
      const room = this.#room();
      this.#steady = this.#zoomFor(reference, room, this.#least());
      this.#el.style.setProperty("--room", `${room}px`);
    }
    if (!this.#steady) {
      // full size (chosen, or the pane too small to fit a page): the printed lines where they fit across it,
      // else flowing as one text (a phone)
      this.#pane.classList.remove("fitted");
      reference.style.removeProperty("--fit");
      this.#pane.classList.toggle("printed", reference.getBoundingClientRect().width <= this.#width() + 0.5);
    }
    this.#el.replaceChildren(...shown);
    this.#pane.classList.toggle("fitted", this.#steady > 0);
    this.#pane.scrollTop = top;
    this.#size = `${this.#pane.clientWidth}×${this.#pane.clientHeight}`;
  }

  /** The shown page at its zoom (after each drawing: app/ui/reader.ts). */
  #apply() {
    const page = this.#el.querySelector<HTMLElement>(":scope > .page");
    if (page) this.dress(page, this.#reader.page);
  }

  /** Page `n`, drawn and in the document as wide as the reader's, made to look as the reader would show it: its
   *  zoom, its lines evened out. Also the page beside the one a finger drags (app/ui/phone.ts). */
  dress(page: HTMLElement, n: number) {
    if (!this.#steady) {
      page.style.removeProperty("--fit");
      if (this.#pane.classList.contains("printed")) this.#even(page);
      else for (const line of page.querySelectorAll<HTMLElement>(".line")) this.#plain(line);
      return;
    }
    let zoom = this.#zooms.get(n);
    if (zoom === undefined) {
      const room = this.#room();
      page.style.setProperty("--fit", String(this.#steady));
      // taller or wider than the reference: its own, smaller (and if not even the smallest fits, that, scrolled
      // a bit)
      const box = page.getBoundingClientRect();
      zoom =
        box.height <= room && box.width <= this.#width() + 0.5
          ? this.#steady
          : this.#zoomFor(page, room, this.#least()) || this.#least();
      this.#zooms.set(n, zoom);
    }
    page.style.setProperty("--fit", String(zoom));
    this.#even(page);
  }

  /** Each printed line evened out as the print does: its words reaching both edges of the column. A line
   *  shorter than the column gets its joins drawn longer (kashida: app/ui/kashida.ts), its spaces taking what's
   *  left; one much shorter (the last suras' short verses) is centred instead; one wider than the column (a few)
   *  is brought into it, its spaces a little narrower, then, if it still must, its words a little smaller. */
  #even(page: HTMLElement) {
    for (const line of page.querySelectorAll<HTMLElement>(".line")) {
      this.#plain(line);
      // its words' own width, against the column's
      line.style.textAlign = line.style.textAlignLast = "start";
      const range = document.createRange();
      range.selectNodeContents(line);
      const natural = range.getBoundingClientRect().width;
      const column = line.getBoundingClientRect().width;
      line.style.removeProperty("text-align");
      line.style.removeProperty("text-align-last");
      const ratio = natural / column;
      const gaps = line.textContent?.match(/[ \u00A0]/g)?.length ?? 0;
      if (ratio < SHORT) line.classList.add("short");
      else if (ratio < 1) this.#stretch(line, column - natural, gaps);
      else if (ratio > 1) {
        const width = parseFloat(getComputedStyle(line).getPropertyValue("--line-width")) || 22;
        const over = (ratio - 1) * width; // em
        const narrower = gaps ? Math.min(over / gaps, TIGHTEST) : 0;
        if (narrower) line.style.wordSpacing = `${-narrower}em`;
        const left = over - narrower * gaps;
        if (left > 0.01) {
          const k = width / (width + left);
          line.style.fontSize = `${k}em`;
          line.style.width = `${width / k}em`;
        }
      }
    }
  }

  /** `room` (px) taken up by the line's joins drawn longer, its spaces growing a little (WIDEST_SPACE) at most:
   *  the Complex's lines are much shorter on some pages than on others (14em against 21em), and the spaces
   *  alone would make those look loose next to the full ones. */
  #stretch(line: HTMLElement, room: number, gaps: number) {
    const probe = element("span", "kashida", KASHIDA.repeat(10));
    const em = document.createElement("span");
    em.style.cssText = "display: inline-block; width: 10em";
    line.append(probe, em);
    const stroke = probe.getBoundingClientRect().width / 10;
    const spaces = (gaps * WIDEST_SPACE * em.getBoundingClientRect().width) / 10;
    probe.remove();
    em.remove();
    const strokes = stroke > 0 ? Math.floor((room - spaces) / stroke) : 0;
    if (strokes <= 0) return;
    // the line's words, each with its places (its text node and the offset in it); the verse numbers left out
    const words: { node: Text; at: number }[][] = [];
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.parentElement?.closest(".num") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const text = node;
      for (const places of joins(text.data)) words.push(places.map((at) => ({ node: text, at })));
    }
    // each text node's strokes put in from its end, so the offsets before them stay right
    const byNode = new Map<Text, [number, number][]>();
    for (const [{ node, at }, count] of share(words, strokes))
      byNode.set(node, [...(byNode.get(node) ?? []), [at, count]]);
    for (const [node, places] of byNode)
      for (const [at, count] of places.sort((a, b) => b[0] - a[0]))
        node.splitText(at).before(element("span", "kashida", KASHIDA.repeat(count)));
  }

  /** The line as the reader drew it: no strokes, no tightening, not centred. */
  #plain(line: HTMLElement) {
    for (const stroke of line.querySelectorAll(".kashida")) stroke.remove();
    line.normalize();
    line.classList.remove("short");
    for (const name of ["word-spacing", "font-size", "width", "text-align", "text-align-last"])
      line.style.removeProperty(name);
  }
}
