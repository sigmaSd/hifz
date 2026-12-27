// A verse held under the finger: a small menu, to copy the verse or to share it with another app. It takes the
// place of Android's own text menu on the mushaf (style.css: nothing is selected there by a finger), which takes
// a word, not a verse, and the page's drawn text, with its lengthened strokes. The words here are the mushaf's
// own data, never what's drawn.
//
// Only where the finger is the pointer: with a mouse, text is selected and copied as in any page.

import type { Quran } from "../../src/quran.ts";
import type { Riwaya } from "../../src/riwayat.ts";
import { isArabic, num, suraName, t } from "./i18n.ts";
import { icon, type IconName } from "./icons.ts";

const HOLD_MS = 450;
/** A finger that moved this far (px) is swiping or scrolling. */
const STILL = 10;

/** The verse as it's copied and shared: its text between the verse's brackets, then where it is and whose
 *  reading it is, as the text and the number may be others in another riwaya. */
export function verseToShare(quran: Quran, riwaya: Riwaya, index: number): string {
  const { sura, aya, text } = quran.verse(index);
  const info = quran.data.suras[sura - 1];
  const where = isArabic()
    ? `[${info.name}: ${num(aya)}، برواية ${riwaya.name.ar}]`
    : `(${info.tname} ${sura}:${aya}, ${riwaya.name.en})`;
  return `\uFD3F${text}\uFD3E ${where}`;
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Android's WebView may refuse that: the older way, from a field out of sight
  }
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true; // no keyboard
  field.style.cssText = "position: fixed; top: 0; opacity: 0";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  return copied;
}

export class VerseMenu {
  readonly el: HTMLElement;
  #quran: Quran;
  #riwaya: Riwaya;
  #page: HTMLElement;
  /** Hands a text to another app; null where there's no way to. */
  #share: ((text: string) => Promise<void>) | null;
  #timer = 0;
  #closing = 0;
  #from: { x: number; y: number } | null = null;
  /** The finger that opened the menu is still down: it moves nothing. */
  #holding = false;
  /** The tap under way only opened or closed the menu: it isn't one on the page. */
  #spent = false;

  /** `page` is where the mushaf is shown (#reader). */
  constructor(
    quran: Quran,
    riwaya: Riwaya,
    page: HTMLElement,
    share: ((text: string) => Promise<void>) | null,
  ) {
    this.#quran = quran;
    this.#riwaya = riwaya;
    this.#page = page;
    this.#share = share;
    this.el = document.createElement("div");
    this.el.className = "menu verse-menu";
    this.el.setAttribute("role", "menu");
    this.el.hidden = true;
    document.body.append(this.el);
    if (!matchMedia("(pointer: coarse)").matches) return;

    document.addEventListener("pointerdown", (e) => this.#down(e), true);
    document.addEventListener("pointermove", (e) => this.#move(e), true);
    for (const event of ["pointerup", "pointercancel"])
      document.addEventListener(event, () => this.#up(), true);
    page.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener(
      "click",
      (e) => {
        if (!this.#spent || !page.contains(e.target as Node)) return;
        e.stopPropagation();
        e.preventDefault();
      },
      true,
    );
    page.parentElement?.addEventListener("scroll", () => this.close(), { passive: true });
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  #down(e: PointerEvent): void {
    this.#up();
    const target = e.target as Element;
    this.#spent = this.isOpen && !this.el.contains(target);
    if (this.#spent) return this.close();
    const verse = target.closest?.<HTMLElement>(".v");
    if (!verse || !e.isPrimary || e.pointerType === "mouse" || !this.#page.contains(verse)) return;
    this.#from = { x: e.clientX, y: e.clientY };
    this.#timer = window.setTimeout(() => {
      this.#holding = this.#spent = true;
      this.open(Number(verse.dataset.i), e.clientX, e.clientY);
    }, HOLD_MS);
  }

  #move(e: PointerEvent): void {
    if (this.#holding) return e.stopPropagation(); // the page isn't swiped with the menu open
    if (this.#from && Math.hypot(e.clientX - this.#from.x, e.clientY - this.#from.y) > STILL) this.#up();
  }

  #up(): void {
    clearTimeout(this.#timer);
    this.#from = null;
    this.#holding = false;
  }

  /** The menu for verse `index`, over the finger at (x, y), or under it at the screen's top. */
  open(index: number, x: number, y: number): void {
    this.close();
    const { sura, aya } = this.#quran.ref(index);
    const heading = document.createElement("p");
    heading.className = "menu-heading";
    heading.textContent = t("verseOf", { sura: suraName(this.#quran.data.suras[sura - 1]), aya: num(aya) });
    const text = verseToShare(this.#quran, this.#riwaya, index);
    const items = [
      this.#item("copy", t("copyVerse"), async (say) => {
        const copied = await copy(text);
        say(t(copied ? "verseCopied" : "verseFailed"));
      }),
    ];
    const share = this.#share;
    if (share)
      items.push(
        this.#item("share", t("shareVerse"), async (say) => {
          try {
            await share(text);
            this.close();
          } catch {
            say(t("verseFailed"));
          }
        }),
      );
    this.el.replaceChildren(heading, ...items);
    // which verse it is: tinted, as long as the menu is there
    for (const part of this.#page.querySelectorAll(`.v[data-i="${index}"]`)) part.classList.add("held");
    this.el.hidden = false;
    const { offsetWidth: width, offsetHeight: height } = this.el;
    const top = y - height - 24;
    this.el.style.top = `${top < 8 ? Math.min(y + 32, innerHeight - height - 8) : top}px`;
    this.el.style.left = `${Math.max(8, Math.min(x - width / 2, innerWidth - width - 8))}px`;
  }

  #item(
    name: IconName,
    label: string,
    act: (say: (what: string) => void) => Promise<void>,
  ): HTMLButtonElement {
    const button = document.createElement("button");
    button.setAttribute("role", "menuitem");
    button.innerHTML = icon(name);
    const words = document.createElement("span");
    words.setAttribute("role", "status");
    words.textContent = label;
    button.append(words);
    button.addEventListener("click", () => {
      // what came of it, for a moment
      void act((what) => {
        words.textContent = what;
        clearTimeout(this.#closing);
        this.#closing = window.setTimeout(() => this.close(), 1100);
      });
    });
    return button;
  }

  close(): void {
    clearTimeout(this.#closing);
    if (!this.isOpen) return;
    this.el.hidden = true;
    for (const part of document.querySelectorAll(".v.held")) part.classList.remove("held");
  }
}
