// The mushaf's styles (docs/themes.md): how the page is dressed, one stylesheet on top of style.css. The plain
// page is style.css alone; the built-in ones are app/ui/public/themes/<id>.css; the reader's own are the CSS
// files they put in the styles folder (<data>/themes: src/server/hifz.ts), served under /user-themes/. Chosen
// from the bar's menu, kept in the browser. A style of the reader's own is read again whenever the window comes
// back, so it can be written with the page beside it. The menu also chooses the page's size (app/ui/fit.ts):
// fitted to the window, or at its full size, scrolled.

import type { PageFit, PageSize } from "./fit.ts";
import { t } from "./i18n.ts";

const KEY = "hifz.theme";

type Theme = { id: string; name: () => string; href: string | null };

const BUILT_IN: Theme[] = [
  { id: "plain", name: () => t("themePlain"), href: null },
  { id: "tunisian", name: () => t("themeTunisian"), href: "/themes/tunisian.css" },
];

const own = (name: string): Theme => ({
  id: `user:${name}`,
  name: () => name,
  href: `/user-themes/${encodeURIComponent(name)}.css`,
});

/** What /user-themes/ says: the folder, the styles in it, and whether the app can show the folder. */
type Yours = { folder: string | null; themes: string[]; canShow: boolean };

const saved = () => {
  try {
    return localStorage.getItem(KEY) ?? "plain";
  } catch {
    return "plain";
  }
};

export class Themes {
  #link: HTMLLinkElement;
  #menu: HTMLElement;
  #button: HTMLButtonElement;
  #current: Theme;
  /** The page's size (set once the reader is there), and what to tell when a style is in effect: its sheet
   *  loaded, or taken away (the fit measures the page again). */
  pageFit: PageFit | null = null;
  #changed = () => this.pageFit?.refresh();

  constructor(button: HTMLButtonElement, menu: HTMLElement) {
    this.#button = button;
    this.#menu = menu;
    this.#link = document.createElement("link");
    this.#link.rel = "stylesheet";
    this.#link.id = "mushaf-theme";
    this.#link.addEventListener("load", this.#changed);
    document.head.append(this.#link);
    const id = saved();
    this.#current =
      BUILT_IN.find((theme) => theme.id === id) ?? (id.startsWith("user:") ? own(id.slice(5)) : BUILT_IN[0]);
    this.#apply();

    button.addEventListener("click", () => (menu.hidden ? void this.open() : this.close()));
    document.addEventListener("pointerdown", (event) => {
      if (!menu.hidden && !event.composedPath().some((el) => el === menu || el === button)) this.close();
    });
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        this.close();
        button.focus();
      }
    });
    // a style of the reader's own, edited meanwhile: read again
    window.addEventListener("focus", () => {
      if (this.#current.id.startsWith("user:")) this.#apply(true);
    });
  }

  async open() {
    let yours: Yours = { folder: null, themes: [], canShow: false };
    try {
      const response = await fetch("/user-themes/");
      if (response.ok) yours = (await response.json()) as Yours;
    } catch {
      // the page alone (vp dev): the built-in styles only
    }
    const item = (theme: Theme) => {
      const b = document.createElement("button");
      b.setAttribute("role", "menuitemradio");
      b.setAttribute("aria-checked", String(theme.id === this.#current.id));
      b.textContent = theme.name();
      b.addEventListener("click", () => this.choose(theme));
      return b;
    };
    const items: HTMLElement[] = BUILT_IN.map(item);
    if (yours.themes.length) {
      items.push(Object.assign(document.createElement("hr"), { role: "separator" }));
      items.push(...yours.themes.map((name) => item(own(name))));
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
    if (yours.folder) {
      items.push(Object.assign(document.createElement("hr"), { role: "separator" }));
      if (yours.canShow) {
        const show = document.createElement("button");
        show.setAttribute("role", "menuitem");
        show.textContent = t("themesShow");
        show.addEventListener("click", () => {
          void fetch("/desktop/themes/show", { method: "POST" });
          this.close();
        });
        items.push(show);
      } else {
        const hint = document.createElement("p");
        hint.className = "menu-hint";
        // the path left to right, whatever the sentence around it
        hint.textContent = t("themesHint", { folder: `\u2066${yours.folder}\u2069` });
        items.push(hint);
      }
    }
    this.#menu.replaceChildren(...items);
    this.#menu.hidden = false;
    this.#button.setAttribute("aria-expanded", "true");
    this.#menu.querySelector<HTMLElement>("[aria-checked=true]")?.focus(); // the style's
  }

  close() {
    this.#menu.hidden = true;
    this.#button.setAttribute("aria-expanded", "false");
  }

  choose(theme: Theme) {
    this.#current = theme;
    try {
      localStorage.setItem(KEY, theme.id);
    } catch {
      // storage blocked: the style lasts until the page is closed
    }
    this.#apply();
    this.close();
  }

  /** The chosen style's sheet in the page (`fresh`: read again, not from the cache, and swapped in once it's
   *  loaded, so the page isn't drawn without it meanwhile). */
  #apply(fresh = false) {
    const { id, href } = this.#current;
    document.documentElement.dataset.theme = id.startsWith("user:") ? "user" : id;
    if (!href) {
      this.#link.removeAttribute("href");
      return this.#changed();
    }
    if (!fresh) {
      this.#link.href = href;
      return;
    }
    const next = this.#link.cloneNode() as HTMLLinkElement;
    next.href = `${href}?v=${Date.now()}`;
    const swap = () => {
      if (this.#current.id !== id) return next.remove(); // another style chosen meanwhile
      this.#link.remove();
      this.#link = next;
      next.addEventListener("load", this.#changed); // a clone has no listeners: the next style's sheet, told too
      this.#changed();
    };
    next.addEventListener("load", swap, { once: true });
    next.addEventListener("error", swap, { once: true });
    this.#link.after(next);
  }
}
