// The mushaf reader: one page of the Madani mushaf at a time (memorizers learn by page), verses tappable to
// select them, and three test modes that hide the text (all of it, or all but each verse's first word) until a
// verse is tapped. The companion drives it too (app/ui/main.ts follows its tool calls): open() turns to a verse
// and highlights it, setMode() hides the text for a test.

import { arabicDigits, type Quran } from "../../src/quran.ts";
import { isArabic, num, t } from "./i18n.ts";
import type { TestMode } from "../../src/companion.ts";

const KEY = "hifz.page";

const remember = (page: number) => {
  try {
    localStorage.setItem(KEY, String(page));
  } catch {
    /* storage blocked: the page just won't be remembered */
  }
};

/** The last page read, or 1. */
export function rememberedPage(): number {
  try {
    const n = Number(localStorage.getItem(KEY));
    return n >= 1 && n <= 604 ? n : 1;
  } catch {
    return 1;
  }
}

export class MushafReader {
  readonly quran: Quran;
  page = 1;
  mode: TestMode = "show";
  /** Verse index the user selected, or null. */
  selected: number | null = null;
  /** Verses got wrong in a test (the study panel's mistakes): their numbers are marked. */
  #slips = new Set<number>();
  #playing: number | null = null;
  #el: HTMLElement;
  #scroller: HTMLElement;
  #focus: [number, number] | null = null;
  #revealed = new Set<number>();
  #listeners: (() => void)[] = [];

  constructor(quran: Quran, el: HTMLElement, scroller: HTMLElement) {
    this.quran = quran;
    this.#el = el;
    this.#scroller = scroller;
    el.addEventListener("click", (e) => {
      const v = (e.target as HTMLElement).closest<HTMLElement>(".v");
      if (v) this.#tap(Number(v.dataset.i));
    });
  }

  /** Called after every change (page, selection, mode): the top bar and selection bar follow. */
  onChange(fn: () => void) {
    this.#listeners.push(fn);
  }

  goPage(n: number, scroll: "top" | "keep" = "top") {
    const page = Math.min(604, Math.max(1, Math.trunc(n) || 1));
    if (page !== this.page) {
      this.#revealed.clear();
      this.#focus = null;
    }
    this.page = page;
    remember(page);
    this.#render();
    if (scroll === "top") this.#scroller.scrollTop = 0;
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

  /** The verse being recited (the player), highlighted; its page shown if it's on another. */
  setPlaying(index: number | null) {
    if (index === this.#playing) return;
    this.#playing = index;
    if (index !== null) {
      const { sura, aya } = this.quran.ref(index);
      const page = this.quran.pageOf(sura, aya);
      if (page !== this.page) {
        this.goPage(page);
        return;
      }
    }
    this.#render();
    if (index !== null)
      this.#el
        .querySelector(`.v[data-i="${index}"]`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  setSlips(slips: Set<number>) {
    this.#slips = slips;
    this.#render();
  }

  select(index: number | null) {
    this.selected = index;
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
    const q = this.quran;
    const frag = document.createDocumentFragment();
    let block: HTMLElement | null = null;
    for (const v of q.page(this.page)) {
      const { basmala, text } = q.display(v);
      if (v.aya === 1) {
        const info = q.data.suras[v.sura - 1];
        const head = document.createElement("div");
        head.className = "sura-head";
        head.textContent = `سورة ${info.name}`;
        const small = document.createElement("small");
        small.dir = isArabic() ? "rtl" : "ltr";
        // in Arabic: السورة ٢٩ · ٦٩ آية · مكية; in English the name too, transliterated and translated
        small.textContent = [
          t("suraNumber", { n: v.sura }).replace(/\d+/g, (d) => num(Number(d))),
          ...(isArabic() ? [] : [`${info.tname} · ${info.ename}`]),
          t("versesCount", { n: info.ayas }).replace(/\d+/g, (d) => num(Number(d))),
          t(info.type === "Meccan" ? "meccan" : "medinan"),
        ].join(" · ");
        head.append(small);
        frag.append(head);
        if (basmala) {
          const b = document.createElement("div");
          b.className = "basmala";
          b.textContent = q.data.basmala;
          frag.append(b);
        }
        block = null;
      }
      if (!block) {
        block = document.createElement("p");
        frag.append(block);
      }
      const span = document.createElement("span");
      span.className = "v";
      span.dataset.i = String(v.index);
      if (this.selected === v.index) span.classList.add("selected");
      if (this.#slips.has(v.index)) span.classList.add("slip");
      if (this.#playing === v.index) span.classList.add("playing");
      if (this.#focus && v.index >= this.#focus[0] && v.index <= this.#focus[1]) span.classList.add("focus");
      const shown = this.mode === "show" || this.#revealed.has(v.index);
      if (shown) span.append(text);
      else {
        // Hidden in place: the words stay where they are, covered, so the page keeps its lines (memorizers
        // remember where a verse sits on the page) and a tap reveals it without anything moving.
        // the first word is the first with letters: a hizb sign (\u06DE) before it isn't one
        const cut = this.mode === "first_word" ? text.search(/(?<=[\u0621-\u064A\u0671-\u06D3][^ ]*) /) : 0;
        if (cut > 0) span.append(text.slice(0, cut + 1));
        const cover = document.createElement("span");
        cover.className = "cover";
        cover.textContent = cut > 0 ? text.slice(cut + 1) : cut === 0 ? text : "";
        cover.title = t("tapToReveal");
        if (cover.textContent) span.append(cover);
        else span.append(text); // one word only: nothing to hide in first-word mode
      }
      const marker = document.createElement("span");
      marker.className = "num";
      // the digits alone: the Qalun font draws the verse's ornament around them (as the Complex's own text has it:
      // a non-breaking space, then the number)
      marker.textContent = `\u00A0${arabicDigits(v.aya)} `;
      span.append(marker);
      block.append(span, " ");
    }
    const foot = document.createElement("div");
    foot.className = "page-foot";
    foot.textContent = num(this.page);
    frag.append(foot);
    this.#el.replaceChildren(frag);
    for (const fn of this.#listeners) fn();
  }
}
