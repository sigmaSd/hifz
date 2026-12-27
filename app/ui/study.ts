// The Study panel, over the mushaf: today's work (the next new page, the recent pages, the old ones due), the
// page you're on (memorized or not, its reviews, its similar verses, its mistakes), and every mistake noted.
// The schedule itself is src/study.ts; this keeps it in the browser and draws it. Built with text only.

import type { Quran } from "../../src/quran.ts";
import { date, num, suraName, t, todayLong, type Key } from "./i18n.ts";
import { whenIdle } from "./idle.ts";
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
import { FIRST, storageKey } from "../../src/riwayat.ts";
import type { MushafReader } from "./reader.ts";
export type Tab = "today" | "page" | "mistakes";
const TABS: [Tab, Key][] = [
  ["today", "today"],
  ["page", "thisPage"],
  ["mistakes", "mistakes"],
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

/** How many pages' similar verses are kept. */
const SIMILAR_KEPT = 20;

export class StudyPanel {
  study: Study;
  #quran: Quran;
  #reader: MushafReader;
  #el: HTMLElement;
  #toggle: HTMLButtonElement;
  #tab: Tab = "today";
  /** Where the study is kept: the riwaya's. */
  #key: string;
  /** Similar verses of each page, once worked out (it takes a moment the first time). */
  #similar = new Map<number, HTMLElement>();

  constructor(quran: Quran, reader: MushafReader, el: HTMLElement, toggle: HTMLButtonElement) {
    this.#quran = quran;
    this.#reader = reader;
    this.#el = el;
    this.#toggle = toggle;
    // each riwaya's study its own (src/study.ts)
    this.#key = storageKey("hifz.study", reader.riwaya);
    let kept: string | null = null;
    try {
      kept = localStorage.getItem(this.#key);
    } catch {
      // storage blocked: this visit only
    }
    this.study = parseStudy(kept, reader.riwaya.id, reader.riwaya.id === FIRST.id);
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

  get isOpen(): boolean {
    return !this.#el.hidden;
  }

  /** The drawer's tab, shown or last shown. */
  get tab(): Tab {
    return this.#tab;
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
        localStorage.setItem(this.#key, JSON.stringify(this.study));
      } catch {
        // storage blocked or full: kept for this visit
      }
    }
    const today = todays(this.study, this.#today());
    const due = today.recent.length + today.old.length;
    // the button's icon stays; its count shows what's due
    const count = this.#toggle.querySelector<HTMLElement>(".count");
    if (count) {
      count.hidden = due === 0;
      count.textContent = num(due);
    }
    this.#toggle.title =
      due > 0 ? t("studyDue", { n: due }).replace(/\d+/g, (d) => num(Number(d))) : t("study");
    this.#reader.setSlips(new Set(this.study.slips.map((s) => s.index)));
    if (!this.#el.hidden) this.#render();
  }

  #pageName(page: number) {
    const first = this.#quran.page(page)[0];
    return t("pageOf", { page: num(page), sura: suraName(this.#quran.data.suras[first.sura - 1]) });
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
      const b = button(t(label), () => {
        this.#tab = tab;
        this.#render();
      });
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(tab === this.#tab));
      tabs.append(b);
    }
    const close = button("✕", () => this.close(), "ghost close");
    close.setAttribute("aria-label", t("close"));
    head.append(tabs, close);
    const body = make("div", "study-body");
    if (this.#tab === "today") this.#todayTab(body);
    else if (this.#tab === "page") this.#pageTab(body);
    else this.#mistakesTab(body);
    this.#el.replaceChildren(head, body);
  }

  #row(page: number, ...actions: HTMLElement[]) {
    const row = make("div", "study-row");
    const name = button(this.#pageName(page), () => this.#go(page), "link");
    name.title = t("openPage");
    row.append(name, ...actions);
    return row;
  }

  #reviewButtons(page: number) {
    return [
      button(t("good"), () => {
        review(this.study, page, "good", this.#today());
        this.#changed();
      }),
      button(t("hard"), () => {
        review(this.study, page, "hard", this.#today());
        this.#changed();
      }),
    ];
  }

  #todayTab(body: HTMLElement) {
    const today = todays(this.study, this.#today());
    body.append(make("p", "muted", todayLong()));
    const section = (title: string, hint: string, pages: number[]) => {
      if (pages.length === 0) return;
      body.append(make("h3", "", `${title} (${num(pages.length)})`), make("p", "hint", hint));
      for (const page of pages) body.append(this.#row(page, ...this.#reviewButtons(page)));
    };
    if (today.next) {
      body.append(make("h3", "", t("newPage")), make("p", "hint", t("newHint")));
      body.append(
        this.#row(
          today.next,
          button(t("memorized"), () => {
            memorize(this.study, today.next!, this.#today());
            this.#changed();
          }),
        ),
      );
    }
    section(t("recent"), t("recentHint"), today.recent);
    section(t("review"), t("reviewHint"), today.old);
    if (Object.keys(this.study.pages).length === 0) {
      body.append(make("p", "hint", t("nothingYet")));
    }
    const known = make("details", "known");
    known.append(make("summary", "", t("knownPages")));
    const from = make("input");
    const to = make("input");
    for (const [input, label] of [
      [from, t("fromPage")],
      [to, t("toPage")],
    ] as const) {
      Object.assign(input, { type: "number", min: "1", max: "604", inputMode: "numeric" });
      input.setAttribute("aria-label", label);
    }
    const mark = button(t("markMemorized"), () => {
      const a = Number(from.value);
      const b = Number(to.value || from.value);
      if (!(a >= 1 && b >= a && b <= 604)) return;
      memorizeKnown(this.study, a, b, this.#today());
      this.#changed();
    });
    const row = make("div", "study-row");
    row.append(from, make("span", "muted", t("to")), to, mark);
    known.append(row, make("p", "hint", t("knownHint")));
    body.append(known);
  }

  #pageTab(body: HTMLElement) {
    const page = this.#reader.page;
    body.append(make("h3", "", this.#pageName(page)));
    const state = this.study.pages[page];
    if (!state) {
      body.append(
        make("p", "hint", t("notMarked")),
        button(t("iMemorized"), () => {
          memorize(this.study, page, this.#today());
          this.#changed();
        }),
      );
    } else {
      const facts = make(
        "p",
        "hint",
        `${t("memorizedOn", { date: date(state.since), due: date(state.due) })} ${t("reviewsCount", { n: state.reviews }).replace(/\d+/g, (d) => num(Number(d)))}`,
      );
      const row = make("div", "study-row");
      row.append(
        make("span", "muted", t("reviewedNow")),
        ...this.#reviewButtons(page),
        button(
          t("notMemorized"),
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
      body.append(make("h3", "", t("mistakesHere")));
      const counts = new Map<number, number>();
      for (const s of slips) counts.set(s.index, (counts.get(s.index) ?? 0) + 1);
      const list = make("p");
      for (const [index, n] of counts) list.append(verseLink(this.#ref(index)), n > 1 ? ` ×${n}  ` : "  ");
      body.append(list);
    }

    body.append(make("h3", "", t("similarVerses")), make("p", "hint", t("similarHint")));
    let similar = this.#similar.get(page);
    if (!similar) {
      similar = make("div", "similar");
      if (this.#similar.size >= SIMILAR_KEPT) this.#similar.delete(this.#similar.keys().next().value!);
      this.#similar.set(page, similar);
      whenIdle(this.#findSimilar(page, similar));
    }
    body.append(similar);
  }

  /** The page's similar verses put in `similar`, a verse at each step. */
  *#findSimilar(page: number, similar: HTMLElement): Generator<void, void> {
    yield* this.#quran.readySimilar();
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
      yield;
    }
    if (!similar.firstChild) similar.append(make("p", "hint", t("noneOnPage")));
  }

  #mistakesTab(body: HTMLElement) {
    if (this.study.slips.length === 0) {
      body.append(make("p", "hint", t("noMistakes")));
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
          make("span", "muted", t("mistakeOn", { page: num(s.page), date: date(s.day) })),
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
