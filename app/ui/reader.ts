// The mushaf reader: one page of the Madani mushaf at a time (memorizers learn by page), verses tappable to
// select them, and three test modes that hide the text (all of it, or all but each verse's first word) until a
// verse is tapped. The companion drives it too (app/ui/main.ts follows its tool calls): open() turns to a verse
// and highlights it, setMode() hides the text for a test.
//
// A page is drawn as a printed one is laid out (style.css): its body, the sura headings and the verses in their
// printed lines, and its foot, the page's number.

import { Glide } from "./glide.ts";
import { PageTurn } from "./turn.ts";
import { arabicDigits, type Quran } from "../../src/quran.ts";
import { isArabic, num, t } from "./i18n.ts";
import type { TestMode } from "../../src/companion.ts";
import { FIRST, riwayaOf, storageKey, type Riwaya } from "../../src/riwayat.ts";
import { wordsIn } from "../../src/trail.ts";

/** Where the page read is kept: each riwaya its own (its pages aren't the other's). */
const keyOf = (riwaya: Riwaya) => storageKey("hifz.page", riwaya);

const element = (tag: string, className: string, text = "") => {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
};

/** The sign over the words of a prostration: the Complex's fonts draw it as a line over the word it ends. */
const SAJDA = "\u06E4";

/** A verse's words, as text; those of a prostration each in a span of its own, its sign too: the
 *  font Hafs is drawn in lacks the sign, and style.css draws the line itself. */
function words(list: string[]): (string | Node)[] {
  if (!list.some((word) => word.includes(SAJDA))) return [list.join(" ")];
  return list.flatMap((word, k) => {
    const space = k ? [" "] : [];
    const at = word.indexOf(SAJDA);
    if (at < 0) return [...space, word];
    const span = element("span", "sajda");
    span.append(word.slice(0, at), element("span", "sajda-sign", SAJDA));
    return [...space, span, word.slice(at + 1)];
  });
}

/** Words to mark, by verse: from 1, or all of it. */
export type Marked = ReadonlyMap<number, ReadonlySet<number> | "all">;

const remember = (riwaya: Riwaya, page: number) => {
  try {
    localStorage.setItem(keyOf(riwaya), String(page));
  } catch {
    /* storage blocked: the page just won't be remembered */
  }
};

/** The last page read in the riwaya's mushaf, or 1. */
export function rememberedPage(riwaya: Riwaya): number {
  try {
    const n = Number(localStorage.getItem(keyOf(riwaya)));
    return n >= 1 && n <= 604 ? n : 1;
  } catch {
    return 1;
  }
}

/** Where the line being recited is kept, in the pane's height: from here to there, and brought here when it isn't. */
const LINE_HIGHEST = 0.05;
const LINE_LOWEST = 0.6;
const LINE_PLACE = 0.2;

export class MushafReader {
  readonly quran: Quran;
  /** Whose reading the mushaf is (src/riwayat.ts). */
  readonly riwaya: Riwaya;
  page = 1;
  mode: TestMode = "show";
  /** Verse index the user selected, or null. */
  selected: number | null = null;
  /** Verses got wrong in a test (the study panel's mistakes): their numbers are marked. */
  #slips = new Set<number>();
  /** The words recited wrong, by verse: from 1, or all of a verse skipped (setMarks). */
  #marks: Marked = new Map();
  /** Those to check: something was heard there, too unclear to tell. */
  #doubts: Marked = new Map();
  #playing: number | null = null;
  /** How much of it was recited, and the line that was last brought into view (at). */
  #share = 0;
  #line = "";
  /** Its lines on the screen, from the page's top, and how long they are together (lineAt). */
  #lines: {
    page: HTMLElement;
    key: string;
    lines: { top: number; bottom: number; width: number }[];
    width: number;
  } | null = null;
  #turn: PageTurn;
  #glide: Glide;
  /** How far down the pages turned from were scrolled, and how wide they were: found again as they were left. */
  #tops = new Map<number, { top: number; width: number }>();
  #el: HTMLElement;
  #scroller: HTMLElement;
  /** The verses the companion showed (open), highlighted until the page changes or the page is tapped. */
  #focus: [number, number] | null = null;
  #revealed = new Set<number>();
  #listeners: (() => void)[] = [];
  /** Set while a verse is being picked (the player's "stop at"): the next one tapped goes there. */
  pick: ((index: number) => void) | null = null;
  /** When the page was last scrolled by hand (a wheel, a finger), and who is told of it. */
  #hand = -Infinity;
  #scrolled: (() => void)[] = [];
  /** The pages drawn, the one shown and those beside it: laying one out takes a phone a tenth of a second, so it's
   *  drawn again only when the test mode changes. A verse revealed keeps what's drawn, uncovered (style.css). */
  #pages = new Map<number, { mode: TestMode; el: HTMLElement }>();

  constructor(quran: Quran, el: HTMLElement, scroller: HTMLElement) {
    this.quran = quran;
    this.riwaya = riwayaOf(quran.data.riwaya) ?? FIRST;
    this.#el = el;
    this.#scroller = scroller;
    this.#turn = new PageTurn(scroller, el);
    this.#glide = new Glide(scroller);
    el.addEventListener("click", (e) => {
      const v = (e.target as HTMLElement).closest<HTMLElement>(".v");
      // the companion's highlight (open) goes at the first tap on the page: it pointed, it was seen
      const pointed = this.#focus !== null;
      this.#focus = null;
      if (v && this.pick) this.pick(Number(v.dataset.i));
      else if (v) this.#tap(Number(v.dataset.i));
      else if (pointed) this.#render();
    });
    for (const event of ["wheel", "touchmove"])
      scroller.addEventListener(event, () => (this.#hand = performance.now()), { passive: true });
    // a finger's scroll goes on after it's lifted: its events are taken as the hand's for a while
    scroller.addEventListener("scroll", () => {
      if (performance.now() - this.#hand < 1500) for (const fn of this.#scrolled) fn();
    });
  }

  /** Called when the reader scrolls the page by hand (not when it scrolls to the verse being recited). */
  onScrolled(fn: () => void) {
    this.#scrolled.push(fn);
  }

  /** Called after every change (page, selection, mode): the top bar and selection bar follow. */
  onChange(fn: () => void) {
    this.#listeners.push(fn);
  }

  /** Page `n` shown, from its top; as far down as it was left with "left" (a page turned to from the one beside
   *  it: a swipe, the arrows), or where the scrolling is with "keep". */
  goPage(n: number, scroll: "left" | "top" | "keep" = "top") {
    const page = Math.min(604, Math.max(1, Math.trunc(n) || 1));
    this.#glide.stop();
    if (page !== this.page) {
      this.#turn.stop();
      this.#revealed.clear();
      this.#focus = null;
      const width = this.#scroller.clientWidth;
      if (Math.abs(page - this.page) > 1) this.#tops.clear();
      else if (width > 0) this.#tops.set(this.page, { top: this.#scroller.scrollTop, width });
    }
    const top = page !== this.page && scroll === "left" ? this.topOf(page) : 0;
    this.page = page;
    remember(this.riwaya, page);
    this.#render();
    if (scroll !== "keep") this.#scroller.scrollTop = top;
  }

  /** How far down page `n` was left, 0 when it wasn't seen (or not as wide as the pages are now). */
  topOf(n: number): number {
    const kept = this.#tops.get(n);
    return kept?.width === this.#scroller.clientWidth ? kept.top : 0;
  }

  open(sura: number, from: number, to: number) {
    const a = this.quran.index(sura, from);
    const b = this.quran.index(sura, to);
    this.goPage(this.quran.pageOf(sura, from), "keep");
    this.#focus = [a, b];
    for (let i = a; i <= b; i++) this.#revealed.add(i);
    this.#render();
    this.#el.querySelector(`.v[data-i="${a}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  setMode(mode: TestMode) {
    this.mode = mode;
    this.#revealed.clear();
    this.#render();
  }

  /** The verse being recited, underlined; brought into view with `follow`, its page turned to if it's on another.
   *  `share`: how much of it was recited, 0 to 1 (at); `on`: the page that is on, where the verse runs over one's end. */
  setPlaying(index: number | null, follow = true, share = 0, on?: number) {
    const same = index === this.#playing;
    if (same && (index === null || !follow)) return;
    this.#playing = index;
    this.#share = share;
    // another verse, or back to it from elsewhere: its line is looked for again
    if (!same || !this.playingShown) this.#line = "";
    if (index === null || !follow) return this.#render();
    const { sura, aya } = this.quran.ref(index);
    const page = on ?? this.quran.pageOf(sura, aya);
    const step = page - this.page;
    if (step === 0) {
      if (!same) this.#render();
    } else {
      const old = this.#el.querySelector<HTMLElement>(".page");
      const top = this.#scroller.scrollTop;
      this.goPage(page);
      this.at(share, true);
      // from one page to the next (or back to the one before), seen turning
      if (old && (step === 1 || step === -1)) this.#turn.play(old, step, top);
    }
    this.at(share);
  }

  /** How much of the verse being recited was, 0 to 1: where the page is scrolled, the line it's at is kept in view,
   *  with the next ones under it. Only when it comes to another line, so that a page moved a little stays.
   *  `now`: without seeing it move (a page just turned to). */
  at(share: number, now = false) {
    this.#share = share;
    const pane = this.#scroller;
    if (pane.scrollHeight <= pane.clientHeight + 1) return; // the whole page is in view
    const at = this.#lineAt();
    if (!at || at.line === this.#line) return;
    this.#line = at.line;
    const height = pane.clientHeight;
    if (at.top >= height * LINE_HIGHEST && at.bottom <= height * LINE_LOWEST) return;
    this.#glide.go(at.page, pane.scrollTop + at.top - height * LINE_PLACE, now);
  }

  /** The line on the screen the recitation is at (a verse's lines, each as long as it is drawn), and where it is
   *  in the pane, or will be once the page has stopped moving. Asked many times a second: the verse's lines are
   *  measured once, for as long as the page keeps its size. */
  #lineAt(): { line: string; page: HTMLElement; top: number; bottom: number } | null {
    const page = this.#el.querySelector<HTMLElement>(".page");
    if (!page || this.#playing === null) return null;
    const own = page.getBoundingClientRect();
    const key = `${this.#playing} ${own.width} ${own.height}`;
    if (this.#lines?.page !== page || this.#lines.key !== key) {
      const lines = [...page.querySelectorAll(".v.playing")]
        .flatMap((part) => [...part.getClientRects()])
        .filter((rect) => rect.width > 1)
        .map((rect) => ({ top: rect.top - own.top, bottom: rect.bottom - own.top, width: rect.width }));
      this.#lines = { page, key, lines, width: lines.reduce((sum, line) => sum + line.width, 0) };
    }
    const { lines, width } = this.#lines;
    if (!lines.length) return null;
    // of a verse that runs over the page's end, the part that's here
    const { from, to, of } = this.quran.partOn(this.page, this.#playing);
    let left = Math.max(0, Math.min(1, (this.#share * of - from) / (to - from))) * width;
    let k = 0;
    while (k < lines.length - 1 && left >= lines[k].width) left -= lines[k++].width;
    const top = own.top - this.#glide.offset - this.#scroller.getBoundingClientRect().top;
    return {
      line: `${this.#playing} ${Math.round(lines[k].top - lines[0].top)}`,
      page,
      top: top + lines[k].top,
      bottom: top + lines[k].bottom,
    };
  }

  /** Whether the line being recited is in view. */
  get playingShown(): boolean {
    const at = this.#lineAt();
    return at !== null && at.bottom > 0 && at.top < this.#scroller.clientHeight;
  }

  setSlips(slips: Set<number>) {
    this.#slips = slips;
    this.#render();
  }

  /** The words the reader got wrong while reciting (app/ui/reciter.ts), marked on the page, and those to check, more
   *  lightly. */
  setMarks(marks: Marked, doubts: Marked) {
    this.#marks = marks;
    this.#doubts = doubts;
    this.drawMarks();
  }

  /** The marks drawn over the pages as they are now: the browser colours these words (a highlight: style.css)
   *  without anything on the page changing, so its lines stay as they were evened out. Drawn again whenever they
   *  are (app/ui/fit.ts). A word covered in a test isn't marked: the mark would show it. */
  drawMarks() {
    if (!("highlights" in CSS)) return;
    this.#highlight("mistake", this.#marks);
    this.#highlight("doubt", this.#doubts);
  }

  #highlight(name: string, marks: Marked) {
    const ranges: Range[] = [];
    if (marks.size)
      for (const { el } of this.#pages.values())
        for (const part of el.querySelectorAll<HTMLElement>(".v")) {
          const verse = Number(part.dataset.i);
          const revealed = part.classList.contains("revealed");
          const marked = marks.get(verse);
          if (marked) ranges.push(...this.#wordRanges(part, marked, revealed));
        }
    if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges));
    else CSS.highlights.delete(name);
  }

  /** Where the marked words are in a verse's part on a line; those under its cover too, or not. */
  #wordRanges(part: HTMLElement, marked: ReadonlySet<number> | "all", under: boolean): Range[] {
    const words = wordsIn(this.quran.data.uthmani[Number(part.dataset.i)]);
    const wanted = new Set(words.filter((_, k) => marked === "all" || marked.has(k + 1)));
    const ranges = new Map<number, Range>();
    const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    let piece = Number(part.dataset.from);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const parent = node.parentElement!;
      if (parent.closest(".num")) continue;
      const shown = under || !parent.closest(".cover");
      for (let at = 0; at < node.length; at++) {
        if (node.data[at] === " ") piece++;
        else if (shown && wanted.has(piece)) {
          let range = ranges.get(piece);
          if (!range) {
            ranges.set(piece, (range = document.createRange()));
            range.setStart(node, at);
          }
          range.setEnd(node, at + 1);
        }
      }
    }
    return [...ranges.values()];
  }

  select(index: number | null) {
    this.selected = index;
    this.#render();
  }

  /** The verses revealed in a test, on this page. */
  get revealed(): number[] {
    return [...this.#revealed];
  }

  /** In a test, the verses of `on` that are on this page shown, and those of `off` hidden again (recited from
   *  memory: app/ui/reciter.ts). */
  reveal(on: Iterable<number>, off: Iterable<number> = []) {
    if (this.mode === "show") return;
    const here = new Set(this.quran.shownOn(this.page));
    const before = [...this.#revealed].join(" ");
    for (const i of off) this.#revealed.delete(i);
    for (const i of on) if (here.has(i)) this.#revealed.add(i);
    if ([...this.#revealed].join(" ") !== before) this.#render();
  }

  /** Back where the last visit left off (app/ui/view.ts): its test mode, the verse selected and the verses
   *  revealed, those that are on this page. */
  resume(mode: TestMode, selected: number | null, revealed: number[]) {
    const here = new Set(this.quran.shownOn(this.page));
    this.mode = mode;
    this.selected = selected !== null && here.has(selected) ? selected : null;
    this.#revealed = new Set(revealed.filter((i) => here.has(i)));
    this.#render();
  }

  #tap(i: number) {
    if (this.mode !== "show" && !this.#revealed.has(i)) {
      this.#revealed.add(i);
      this.#render();
      return;
    }
    this.select(this.selected === i ? null : i);
  }

  #render() {
    const page = this.take(this.page);
    if (this.#el.childNodes.length !== 1 || this.#el.firstChild !== page) this.#el.replaceChildren(page);
    for (const fn of this.#listeners) fn();
    this.drawMarks();
  }

  /** Page `n` with its verses marked as they are now (selected, recited…): the one drawn before when there is
   *  one, taken from where it was (beside the page a finger drags: app/ui/phone.ts). */
  take(n: number): HTMLElement {
    let kept = this.#pages.get(n);
    if (kept?.mode !== this.mode) this.#pages.set(n, (kept = { mode: this.mode, el: this.draw(n) }));
    for (const k of this.#pages.keys()) if (k !== n && Math.abs(k - this.page) > 1) this.#pages.delete(k);
    for (const v of kept!.el.querySelectorAll<HTMLElement>(".v")) {
      const i = Number(v.dataset.i);
      // turning the page hides what was revealed
      v.classList.toggle("revealed", n === this.page && this.#revealed.has(i));
      v.classList.toggle("selected", this.selected === i);
      v.classList.toggle("slip", this.#slips.has(i));
      v.classList.toggle("playing", this.#playing === i);
      v.classList.toggle("focus", this.#focus !== null && i >= this.#focus[0] && i <= this.#focus[1]);
    }
    return kept!.el;
  }

  /** Page `n` drawn anew, its verses not marked, not shown: for the page fit to measure (app/ui/fit.ts), and for
   *  take(). */
  draw(n: number): HTMLElement {
    const q = this.quran;
    // the first two pages, Al-Fatiha and Al-Baqara's start: their few lines centred, as printed
    const page = element("article", n <= 2 ? "page opening" : "page");
    page.dataset.page = String(n);
    const body = element("div", "page-body");
    for (const line of q.lines(n)) {
      if ("sura" in line) body.append(this.#suraHead(line.sura));
      else if ("basmala" in line) body.append(element("div", "basmala", q.data.basmala));
      else {
        const el = element("div", "line");
        line.verses.forEach((part, k) => el.append(...(k ? [" "] : []), this.#part(part)));
        body.append(el);
      }
    }
    page.append(body, element("footer", "page-foot", num(n)));
    return page;
  }

  /** A sura's heading: its name, and under it its number, its verses and where it was revealed. */
  #suraHead(sura: number): HTMLElement {
    const info = this.quran.data.suras[sura - 1];
    const title = element("div", "sura-head");
    const small = document.createElement("small");
    small.dir = isArabic() ? "rtl" : "ltr";
    // in Arabic: السورة ٢٩ · ٦٩ آية · مكية; in English the name too, transliterated and translated
    small.textContent = [
      t("suraNumber", { n: sura }).replace(/\d+/g, (d) => num(Number(d))),
      ...(isArabic() ? [] : [`${info.tname} · ${info.ename}`]),
      t("versesCount", { n: info.ayas }).replace(/\d+/g, (d) => num(Number(d))),
      t(info.type === "Meccan" ? "meccan" : "medinan"),
    ].join(" · ");
    title.append(element("span", "sura-name", `سورة ${info.name}`), small);
    return title;
  }

  /** A verse's words on one line (all of it, or its start or end where it runs over to the next line), and its
   *  number after its last word. */
  #part({ index, from, to, last }: { index: number; from: number; to: number; last: boolean }): HTMLElement {
    const all = this.quran.data.uthmani[index].split(" ");
    const span = element("span", "v");
    span.dataset.i = String(index);
    span.dataset.from = String(from);
    // Hidden in place: the words stay where they are, covered, so the page keeps its lines (memorizers remember
    // where a verse sits on the page) and a tap reveals it without anything moving. In first-word mode the
    // verse's first word stays (the first with letters: a hizb sign before it isn't one).
    const shown =
      this.mode === "show"
        ? all.length
        : this.mode === "first_word"
          ? all.findIndex((w) => /[\u0621-\u064A\u0671-\u06D3\u0870-\u0882]/.test(w)) + 1
          : 0;
    const open = all.slice(from, Math.max(from, Math.min(to, shown)));
    const covered = all.slice(from + open.length, to);
    if (open.length) span.append(...words(open), ...(covered.length ? [" "] : []));
    if (covered.length) {
      const cover = element("span", "cover");
      cover.append(...words(covered));
      cover.title = t("tapToReveal");
      span.append(cover);
    }
    if (last) {
      // the verse's end and its number, as the Complex's text writes them (the riwaya's font draws the ornament)
      const { aya } = this.quran.ref(index);
      span.append(element("span", "num", `\u00A0\u06DD${arabicDigits(aya)}`));
    }
    return span;
  }
}
