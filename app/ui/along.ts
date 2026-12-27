// The page going along with a verse being recited, by a reciter (app/ui/player.ts) or by the reader
// (app/ui/reciter.ts): underlined in the mushaf, its page turned to. The reader who turns to another page, or
// scrolls it out of view, stays there: the verse's name (`label`) becomes a button back to it, and the page
// follows again once they press it, come back, or the recitation comes to where they are.

import { t } from "./i18n.ts";
import { icon } from "./icons.ts";
import type { MushafReader } from "./reader.ts";

export class Along {
  #reader: MushafReader;
  #label: HTMLButtonElement;
  /** Whether a recitation is under way: only then is moving elsewhere leaving it. */
  #active: () => boolean;
  /** Told when the reader leaves or comes back: the label is drawn again. */
  #changed: () => void;
  /** The verse being recited (index in the mushaf). */
  verse: number | null = null;
  #share = 0;
  /** The reader is elsewhere: the page isn't turned. And the page they were on. */
  #away = false;
  #pageSeen = 0;

  constructor(reader: MushafReader, label: HTMLButtonElement, active: () => boolean, changed: () => void) {
    this.#reader = reader;
    this.#label = label;
    this.#active = active;
    this.#changed = changed;
    label.addEventListener("click", () => this.#back());
    reader.onScrolled(() => {
      if (active() && this.verse !== null && this.pageOf(this.verse) === reader.page)
        this.away = !reader.playingShown;
    });
  }

  get away(): boolean {
    return this.#away;
  }
  set away(away: boolean) {
    if (away === this.#away) return;
    this.#away = away;
    this.#changed();
  }

  pageOf(index: number): number {
    const { sura, aya } = this.#reader.quran.ref(index);
    return this.#reader.quran.pageOf(sura, aya);
  }

  /** A recitation starts, from the page shown; with `on` it goes on, and a reader who's elsewhere stays there. */
  begin(on = false): void {
    if (!on) this.#away = false;
    this.#pageSeen = this.#reader.page;
  }

  /** The recitation comes to verse `index`, and has recited this much of it (0 to 1). */
  go(index: number, share = 0): void {
    // it comes to the page the reader went to: along with it again
    const page = this.pageOf(index);
    if (page === this.#reader.page && (this.verse === null || this.pageOf(this.verse) !== page))
      this.#away = false;
    this.verse = index;
    this.#share = share;
    this.#reader.setPlaying(index, !this.#away, share);
  }

  /** It goes on in the same verse: this much of it recited. */
  at(share: number): void {
    this.#share = share;
    if (!this.#away) this.#reader.at(share);
  }

  /** The page shown may have changed: while a recitation is under way, whether the reader left its page. */
  moved(): void {
    if (!this.#active()) return;
    const { page } = this.#reader;
    if (page !== this.#pageSeen && this.verse !== null) this.away = this.pageOf(this.verse) !== page;
    this.#pageSeen = page;
  }

  #back(): void {
    if (!this.#away || this.verse === null) return;
    this.away = false;
    this.#reader.setPlaying(this.verse, true, this.#share);
  }

  /** The label: the verse's name, and the way back to it when the reader is elsewhere. */
  draw(name: string): void {
    this.#label.textContent = name;
    this.#label.classList.toggle("away", this.#away);
    this.#label.disabled = !this.#away;
    if (this.#away) this.#label.insertAdjacentHTML("afterbegin", icon("back"));
    const label = this.#away ? t("followAgain", { verse: name }) : "";
    this.#label.title = label;
    if (label) this.#label.setAttribute("aria-label", label);
    else this.#label.removeAttribute("aria-label");
  }
}
