// The Study panel, over the mushaf: today's work (the next new page, the recent pages, the old ones due), the
// page you're on (memorized or not, its reviews, its similar verses, its mistakes), and every mistake noted.
// The schedule itself is src/study.ts; this keeps it in the browser and draws it. Built with text only.

import type { Quran } from "../../src/quran.ts";
import {
  dayOf,
  memorize,
  memorizeKnown,
  parseStudy,
  removeSlip,
  review,
  slip,
  todays,
  unmemorize,
  type Study,
} from "../../src/study.ts";
import type { MushafReader } from "./reader.ts";

const KEY = "hifz.study";
type Tab = "today" | "page" | "mistakes";
const TABS: [Tab, string][] = [
  ["today", "Today"],
  ["page", "This page"],
  ["mistakes", "Mistakes"],
];

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
};
const button = (text: string, action: () => void, className = "") => {
  const b = make("button", className, text);
  b.type = "button";
  b.addEventListener("click", action);
  return b;
};
const verseLink = (ref: string) => {
  const a = make("a", "ref", ref);
  a.href = `#v=${ref}`;
  return a;
};

export class StudyPanel {
  study: Study;
  #quran: Quran;
  #reader: MushafReader;
  #el: HTMLElement;
  #toggle: HTMLButtonElement;
  #tab: Tab = "today";
  /** Similar verses of each page, once worked out (it takes a moment the first time). */
  #similar = new Map<number, HTMLElement>();

  constructor(quran: Quran, reader: MushafReader, el: HTMLElement, toggle: HTMLButtonElement) {
    this.#quran = quran;
    this.#reader = reader;
    this.#el = el;
    this.#toggle = toggle;
    let kept: string | null = null;
    try {
      kept = localStorage.getItem(KEY);
    } catch {
      // storage blocked: this visit only
    }
    this.study = parseStudy(kept);
    toggle.addEventListener("click", () => (el.hidden ? this.open() : this.close()));
    el.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.close();
    });
    // a verse link in the panel opens it in the mushaf: on a phone, the panel makes way
    el.addEventListener("click", (event) => {
      if ((event.target as HTMLElement).closest("a.ref") && this.#narrow()) this.close();
    });
    this.#changed(false);
  }

  open(tab?: Tab) {
    if (tab) this.#tab = tab;
    this.#el.hidden = false;
    this.#toggle.setAttribute("aria-pressed", "true");
    this.#render();
  }

  close() {
    this.#el.hidden = true;
    this.#toggle.setAttribute("aria-pressed", "false");
  }

  /** The reader moved: "This page" follows it. */
  pageChanged() {
    if (!this.#el.hidden && this.#tab === "page") this.#render();
  }

  /** A verse got wrong: noted, its page back to tomorrow. */
  addSlip(index: number) {
    slip(
      this.study,
      index,
      this.#quran.pageOf(this.#quran.ref(index).sura, this.#quran.ref(index).aya),
      this.#today(),
    );
    this.#changed();
  }

  /** For the companion: what's due today, and the mistakes on the page shown. */
  summary(): string {
    const today = todays(this.study, this.#today());
    const memorized = Object.keys(this.study.pages).length;
    const slips = this.study.slips.filter((s) => s.page === this.#reader.page).map((s) => this.#ref(s.index));
    return [
      `memorized pages: ${memorized}`,
      ...(today.recent.length + today.old.length > 0
        ? [`review today: pages ${[...today.recent, ...today.old].join(", ")}`]
        : []),
      ...(today.next ? [`next new page: ${today.next}`] : []),
      ...(slips.length > 0 ? [`mistakes on this page: ${[...new Set(slips)].join(", ")}`] : []),
    ].join("; ");
  }

  #today() {
    return dayOf(new Date());
  }

  #narrow() {
    return matchMedia("(max-width: 760px)").matches;
  }

  #ref(index: number) {
    const { sura, aya } = this.#quran.ref(index);
    return `${sura}:${aya}`;
  }

  /** Saves, then redraws what shows it: the panel, the Study button's count, the reader's marks. */
  #changed(save = true) {
    if (save) {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.study));
      } catch {
        // storage blocked or full: kept for this visit
      }
    }
    const today = todays(this.study, this.#today());
    const due = today.recent.length + today.old.length;
    this.#toggle.textContent = due > 0 ? `Study · ${due}` : "Study";
    this.#toggle.title =
      due > 0 ? `${due} pages to review today` : "Your memorization: today's pages, mistakes";
    this.#reader.setSlips(new Set(this.study.slips.map((s) => s.index)));
    if (!this.#el.hidden) this.#render();
  }

  #pageName(page: number) {
    const first = this.#quran.page(page)[0];
    return `Page ${page} · ${this.#quran.data.suras[first.sura - 1].tname}`;
  }

  #go(page: number) {
    this.#reader.goPage(page);
    if (this.#narrow()) this.close();
  }

  #render() {
    const head = make("div", "study-head");
    const tabs = make("div", "study-tabs");
    tabs.setAttribute("role", "tablist");
    for (const [tab, label] of TABS) {
      const b = button(label, () => {
        this.#tab = tab;
        this.#render();
      });
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(tab === this.#tab));
      tabs.append(b);
    }
    head.append(
      tabs,
      button("✕", () => this.close(), "ghost close"),
    );
    const body = make("div", "study-body");
    if (this.#tab === "today") this.#todayTab(body);
    else if (this.#tab === "page") this.#pageTab(body);
    else this.#mistakesTab(body);
    this.#el.replaceChildren(head, body);
  }

  #row(page: number, ...actions: HTMLElement[]) {
    const row = make("div", "study-row");
    const name = button(this.#pageName(page), () => this.#go(page), "link");
    name.title = "Open it";
    row.append(name, ...actions);
    return row;
  }

  #reviewButtons(page: number) {
    return [
      button("Good", () => {
        review(this.study, page, "good", this.#today());
        this.#changed();
      }),
      button("Hard", () => {
        review(this.study, page, "hard", this.#today());
        this.#changed();
      }),
    ];
  }

  #todayTab(body: HTMLElement) {
    const today = todays(this.study, this.#today());
    const date = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
    body.append(make("p", "muted", date));
    const section = (title: string, hint: string, pages: number[]) => {
      if (pages.length === 0) return;
      body.append(make("h3", "", `${title} (${pages.length})`), make("p", "hint", hint));
      for (const page of pages) body.append(this.#row(page, ...this.#reviewButtons(page)));
    };
    if (today.next) {
      body.append(make("h3", "", "New"), make("p", "hint", "Learn it, then mark it memorized."));
      body.append(
        this.#row(
          today.next,
          button("Memorized", () => {
            memorize(this.study, today.next!, this.#today());
            this.#changed();
          }),
        ),
      );
    }
    section("Recent", "Memorized this past week: recite each one every day.", today.recent);
    section("Review", "Older pages due today: recite, then say how it went.", today.old);
    if (Object.keys(this.study.pages).length === 0) {
      body.append(
        make(
          "p",
          "hint",
          "Nothing memorized yet here. Mark pages as you learn them, or the ones you already know below, and their reviews will show up on the right days.",
        ),
      );
    }
    const known = make("details", "known");
    known.append(make("summary", "", "Pages I already know"));
    const from = make("input");
    const to = make("input");
    for (const [input, label] of [
      [from, "From page"],
      [to, "To page"],
    ] as const) {
      Object.assign(input, { type: "number", min: "1", max: "604", inputMode: "numeric" });
      input.setAttribute("aria-label", label);
    }
    const mark = button("Mark memorized", () => {
      const a = Number(from.value);
      const b = Number(to.value || from.value);
      if (!(a >= 1 && b >= a && b <= 604)) return;
      memorizeKnown(this.study, a, b, this.#today());
      this.#changed();
    });
    const row = make("div", "study-row");
    row.append(from, make("span", "muted", "to"), to, mark);
    known.append(row, make("p", "hint", "Their first reviews are spread over the next two weeks."));
    body.append(known);
  }

  #pageTab(body: HTMLElement) {
    const page = this.#reader.page;
    body.append(make("h3", "", this.#pageName(page)));
    const state = this.study.pages[page];
    if (!state) {
      body.append(
        make("p", "hint", "Not marked memorized."),
        button("I've memorized this page", () => {
          memorize(this.study, page, this.#today());
          this.#changed();
        }),
      );
    } else {
      const facts = make(
        "p",
        "hint",
        `Memorized ${state.since}. ${state.reviews} reviews; next ${state.due}${state.last ? `, last ${state.last}` : ""}.`,
      );
      const row = make("div", "study-row");
      row.append(
        make("span", "muted", "Reviewed now:"),
        ...this.#reviewButtons(page),
        button(
          "Not memorized",
          () => {
            unmemorize(this.study, page);
            this.#changed();
          },
          "ghost",
        ),
      );
      body.append(facts, row);
    }

    const slips = this.study.slips.filter((s) => s.page === page);
    if (slips.length > 0) {
      body.append(make("h3", "", "Mistakes here"));
      const counts = new Map<number, number>();
      for (const s of slips) counts.set(s.index, (counts.get(s.index) ?? 0) + 1);
      const list = make("p");
      for (const [index, n] of counts) list.append(verseLink(this.#ref(index)), n > 1 ? ` ×${n}  ` : "  ");
      body.append(list);
    }

    body.append(
      make("h3", "", "Similar verses"),
      make("p", "hint", "Verses on this page that look like others: the places memorizers slip."),
    );
    let similar = this.#similar.get(page);
    if (!similar) {
      similar = make("div", "similar");
      for (const v of this.#quran.page(page)) {
        for (const match of this.#quran.similar(v.sura, v.aya, 2)) {
          const row = make("div", "similar-row");
          const refs = make("span", "refs");
          refs.append(
            verseLink(`${v.sura}:${v.aya}`),
            " ↔ ",
            verseLink(`${match.verse.sura}:${match.verse.aya}`),
          );
          const shared = make("span", "ar", match.shared);
          shared.dir = "rtl";
          shared.lang = "ar";
          row.append(refs, shared);
          similar.append(row);
        }
      }
      if (!similar.firstChild) similar.append(make("p", "hint", "None on this page."));
      this.#similar.set(page, similar);
    }
    body.append(similar);
  }

  #mistakesTab(body: HTMLElement) {
    if (this.study.slips.length === 0) {
      body.append(
        make(
          "p",
          "hint",
          "None yet. In a test, select the verse you got wrong and press Mistake: it's marked in the mushaf, and its page comes back for review tomorrow.",
        ),
      );
      return;
    }
    const list = make("div");
    this.study.slips
      .map((s, at) => ({ ...s, at }))
      .reverse()
      .forEach((s) => {
        const row = make("div", "study-row");
        row.append(
          verseLink(this.#ref(s.index)),
          make("span", "muted", `page ${s.page} · ${s.day}`),
          button(
            "✕",
            () => {
              removeSlip(this.study, s.at);
              this.#changed();
            },
            "ghost",
          ),
        );
        list.append(row);
      });
    body.append(list);
  }
}
