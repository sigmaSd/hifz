// The settings menu, from the bar: the riwaya the mushaf is in (app/ui/riwaya.ts: chosen rarely, so here), and
// the page's size (app/ui/fit.ts): fitted to the window, or at its full size, scrolled; and, for a recitation, whether
// the words Tilawa isn't sure of are marked too, and whether a mistake is heard (app/ui/knock.ts).

import { RIWAYAT, type Riwaya } from "../../src/riwayat.ts";
import type { RiwayaState } from "../../src/server/site.ts";
import type { PageFit, PageSize } from "./fit.ts";
import { isArabic, t } from "./i18n.ts";
import type { Knock } from "./knock.ts";
import type { Switch } from "./switch.ts";

/** The riwaya read, which others are here or can be fetched, and how to read another (app/ui/riwaya.ts). */
export type Riwayat = { current: Riwaya; state: RiwayaState; choose: (riwaya: Riwaya) => Promise<void> };

export class Settings {
  #menu: HTMLElement;
  #button: HTMLButtonElement;
  /** The page's size (set once the reader is there). */
  pageFit: PageFit | null = null;
  /** The knock at a mistake (set where mistakes are found: app/ui/tilawa.ts). */
  knock: Knock | null = null;
  /** Whether the words it isn't sure of are marked (set with it). */
  doubts: Switch | null = null;
  #riwayat: Riwayat;
  /** A riwaya being fetched (its menu item says so), or one that couldn't be: what the menu says of it. */
  #fetching: { riwaya: Riwaya; failed: boolean } | null = null;

  constructor(button: HTMLButtonElement, menu: HTMLElement, riwayat: Riwayat) {
    this.#riwayat = riwayat;
    this.#button = button;
    this.#menu = menu;

    button.addEventListener("click", () => (menu.hidden ? this.open() : this.close()));
    document.addEventListener("pointerdown", (event) => {
      if (!menu.hidden && !event.composedPath().some((el) => el === menu || el === button)) this.close();
    });
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        this.close();
        button.focus();
      }
    });
  }

  open() {
    const heading = (text: string) =>
      Object.assign(document.createElement("p"), { className: "menu-heading", textContent: text });
    const items: HTMLElement[] = [heading(t("riwaya")), ...RIWAYAT.map((riwaya) => this.#riwayaItem(riwaya))];
    const fetching = this.#fetching;
    if (fetching) {
      const name = this.#name(fetching.riwaya);
      const hint = Object.assign(document.createElement("p"), {
        className: "menu-hint",
        textContent: t(fetching.failed ? "riwayaFailed" : "riwayaFetching", { riwaya: name }),
      });
      hint.setAttribute("role", "status");
      items.push(hint);
    }
    const fit = this.pageFit;
    if (fit) {
      const size = (value: PageSize, label: string) => {
        const b = document.createElement("button");
        b.setAttribute("role", "menuitemradio");
        b.setAttribute("aria-checked", String(fit.mode === value));
        b.textContent = label;
        b.addEventListener("click", () => {
          fit.set(value);
          this.close();
        });
        return b;
      };
      items.push(Object.assign(document.createElement("hr"), { role: "separator" }));
      items.push(size("fit", t("pageFit")), size("scroll", t("pageScroll")));
    }
    const { knock, doubts } = this;
    const check = (what: { on: boolean }, label: string, after = () => {}) => {
      const b = document.createElement("button");
      b.setAttribute("role", "menuitemcheckbox");
      b.setAttribute("aria-checked", String(what.on));
      b.textContent = label;
      b.addEventListener("click", () => {
        what.on = !what.on;
        b.setAttribute("aria-checked", String(what.on));
        after();
      });
      return b;
    };
    if (knock && doubts)
      items.push(
        Object.assign(document.createElement("hr"), { role: "separator" }),
        check(doubts, t("doubtsMarked")),
        check(knock, t("mistakeSound"), () => knock.play()), // on: heard at once
      );
    this.#menu.replaceChildren(...items);
    this.#menu.hidden = false;
    this.#button.setAttribute("aria-expanded", "true");
    this.#menu.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  }

  #name(riwaya: Riwaya): string {
    return isArabic() ? riwaya.name.ar : riwaya.name.en;
  }

  /** A riwaya to read: the one read checked; one that isn't here, fetched first (where it can be). */
  #riwayaItem(riwaya: Riwaya): HTMLElement {
    const { current, state, choose } = this.#riwayat;
    const b = document.createElement("button");
    b.setAttribute("role", "menuitemradio");
    b.setAttribute("aria-checked", String(riwaya.id === current.id));
    b.textContent = this.#name(riwaya);
    const here = state.ready.includes(riwaya.id);
    if (!here && !state.canFetch) {
      b.disabled = true;
      b.title = t("riwayaMissing");
    }
    b.addEventListener("click", () => {
      if (riwaya.id === current.id || this.#fetching?.failed === false) return this.close();
      this.#fetching = { riwaya, failed: false };
      this.open(); // says it's fetching, if it must be
      choose(riwaya).catch(() => {
        this.#fetching = { riwaya, failed: true };
        if (!this.#menu.hidden) this.open();
      });
    });
    return b;
  }

  close() {
    this.#menu.hidden = true;
    this.#button.setAttribute("aria-expanded", "false");
  }
}
