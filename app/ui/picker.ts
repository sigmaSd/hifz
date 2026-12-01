// The place picker, opened from the sura name in the bar: one search box for a sura (by its Arabic or English
// name, or its number), a page or a juz. A number offers all three that exist ("12": sura 12, page 12, juz
// 12). Arrow keys move, Enter goes, Escape or a click elsewhere closes. Built with text only.

import { normalizeArabic, type Quran } from "../../src/quran.ts";
import { num, suraName, t } from "./i18n.ts";

type Choice = {
  /** A sura's number, shown as a small label before its name. */
  number?: string;
  label: string;
  detail: string;
  arabic?: string;
  go: () => void;
  current?: boolean;
};

/** Arabic-Indic digits typed (٢٥٥) read as numbers too. */
const asNumber = (text: string) => {
  const western = text.trim().replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  return /^\d{1,3}$/.test(western) ? Number(western) : null;
};

export class PlacePicker {
  #quran: Quran;
  #box: HTMLElement;
  #input: HTMLInputElement;
  #list: HTMLElement;
  #button: HTMLButtonElement;
  #choices: Choice[] = [];
  #active = 0;
  #goPage: (page: number) => void;
  #currentSura: () => number;

  constructor(
    quran: Quran,
    box: HTMLElement,
    button: HTMLButtonElement,
    goPage: (page: number) => void,
    currentSura: () => number,
  ) {
    this.#quran = quran;
    this.#box = box;
    this.#button = button;
    this.#input = box.querySelector("input")!;
    this.#list = box.querySelector(".picker-list")!;
    this.#goPage = goPage;
    this.#currentSura = currentSura;
    this.#input.placeholder = t("findPlace");
    this.#input.setAttribute("aria-label", t("findPlace"));
    button.addEventListener("click", () => (box.hidden ? this.open() : this.close()));
    this.#input.addEventListener("input", () => {
      this.#active = 0;
      this.#draw();
    });
    this.#input.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        this.#active = (this.#active + step + this.#choices.length) % Math.max(1, this.#choices.length);
        this.#mark();
      } else if (event.key === "Enter") {
        event.preventDefault();
        this.#choose(this.#active);
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.close();
        button.focus();
      }
    });
    this.#list.addEventListener("click", (event) => {
      const item = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
      if (item) this.#choose(Number(item.dataset.index));
    });
    document.addEventListener("pointerdown", (event) => {
      if (box.hidden) return;
      const path = event.composedPath();
      if (!path.includes(box) && !path.includes(button)) this.close();
    });
  }

  open(): void {
    this.#box.hidden = false;
    this.#button.setAttribute("aria-expanded", "true");
    this.#input.value = "";
    this.#active = 0;
    this.#draw();
    this.#input.focus();
    this.#list.querySelector(".current")?.scrollIntoView({ block: "center" });
  }

  close(): void {
    this.#box.hidden = true;
    this.#button.setAttribute("aria-expanded", "false");
  }

  #choose(index: number): void {
    const choice = this.#choices[index];
    if (!choice) return;
    this.close();
    choice.go();
  }

  #draw(): void {
    const q = this.#quran;
    const query = this.#input.value.trim();
    const n = asNumber(query);
    const choices: Choice[] = [];
    const sura = (k: number): Choice => {
      const info = q.data.suras[k - 1];
      return {
        number: num(k),
        label: suraName(info),
        arabic: info.name,
        detail: t("versesCount", { n: info.ayas }).replace(/\d+/g, (d) => num(Number(d))),
        go: () => this.#goPage(q.pageOf(k, 1)),
        current: k === this.#currentSura(),
      };
    };
    if (n !== null) {
      if (n >= 1 && n <= 114) choices.push(sura(n));
      if (n >= 1 && n <= 604)
        choices.push({ label: t("goPage", { page: num(n) }), detail: "", go: () => this.#goPage(n) });
      if (n >= 1 && n <= 30) {
        const [s, a] = q.data.juz[n - 1];
        choices.push({
          label: t("goJuz", { juz: num(n) }),
          detail: "",
          go: () => this.#goPage(q.pageOf(s, a)),
        });
      }
    } else {
      const arabic = normalizeArabic(query);
      const latin = query.toLowerCase().replace(/[^a-z]/g, "");
      for (let k = 1; k <= 114; k++) {
        const info = q.data.suras[k - 1];
        const matches =
          !query ||
          (arabic && normalizeArabic(info.name).includes(arabic)) ||
          (latin &&
            `${info.tname}${info.ename}`
              .toLowerCase()
              .replace(/[^a-z]/g, "")
              .includes(latin));
        if (matches) choices.push(sura(k));
      }
    }
    this.#choices = choices;
    // with nothing typed, start on the sura shown
    if (!query) this.#active = Math.max(0, this.#currentSura() - 1);
    this.#list.replaceChildren(
      ...choices.map((choice, index) => {
        const item = document.createElement("div");
        item.className = `picker-item${choice.current ? " current" : ""}`;
        item.dataset.index = String(index);
        item.setAttribute("role", "option");
        if (choice.number) {
          const number = item.appendChild(document.createElement("span"));
          number.className = "picker-num";
          number.textContent = choice.number;
        }
        const label = item.appendChild(document.createElement("span"));
        label.className = "picker-label";
        label.textContent = choice.label;
        if (choice.arabic && choice.arabic !== choice.label) {
          const ar = item.appendChild(document.createElement("span"));
          ar.className = "picker-ar";
          ar.lang = "ar";
          ar.textContent = choice.arabic;
        }
        if (choice.detail) {
          const detail = item.appendChild(document.createElement("span"));
          detail.className = "picker-detail";
          detail.textContent = choice.detail;
        }
        return item;
      }),
    );
    if (choices.length === 0) {
      const empty = this.#list.appendChild(document.createElement("p"));
      empty.className = "picker-empty";
      empty.textContent = t("noPlace");
    }
    this.#mark();
  }

  #mark(): void {
    for (const item of this.#list.querySelectorAll<HTMLElement>("[data-index]")) {
      const on = Number(item.dataset.index) === this.#active;
      item.classList.toggle("active", on);
      item.setAttribute("aria-selected", String(on));
      if (on) item.scrollIntoView({ block: "nearest" });
    }
  }
}
