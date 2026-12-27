// The Library: the classical library on this computer (al-Maktaba al-Shamela, when local/config.json names it)
// as books to read, in the mushaf's place (its button in the bar; on a phone, the mushaf's tab). The shelves
// are its categories; a book reads page by page as Shamela numbers them, turned like the mushaf (the next page
// on the left: the arrows, the keys, a swipe), with a box to go to a volume and page and a search in the book.
// A source the companion cited ([shamela/941116], a numbered link in its answer) or a quote's "✓ source" mark
// (#src=941116&q=…, src/quotes.ts) opens its book at its page, the passage and the quoted words highlighted.
// It can be made bigger, like the chat. Everything comes from the local server (src/server/library.ts); the
// book and page you were on, and your recent books, are kept in the browser. Built with text only.
//
// Without a library on this computer, its button opens the setup instead (src/library-setup.ts): what it is
// and how big, where it goes, then the download, unpacking and indexing as they go; then the shelves.

import type { Book, BookInfo, Hit, Page, Place, Shelf } from "../../src/library.ts";
import type { SetupState } from "../../src/library-setup.ts";
import { findQuote } from "../../src/shamela.ts";
import { num, t, type Key } from "./i18n.ts";
import { icon, type IconName } from "./icons.ts";

const KEY = "hifz.library";
type Saved = { book?: number; page?: number; recent: number[] };
type Highlight = { passage?: number; quote?: string };

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
};
const button = (label: string, action: () => void, className = "", iconName?: IconName) => {
  const b = make("button", className);
  b.type = "button";
  if (iconName) {
    b.innerHTML = icon(iconName);
    b.setAttribute("aria-label", label);
    b.title = label;
  } else b.textContent = label;
  b.addEventListener("click", action);
  return b;
};
const arabic = <T extends HTMLElement>(el: T) => {
  el.lang = "ar";
  el.dir = "auto";
  return el;
};

class Unavailable extends Error {
  readonly key: Key;
  constructor(key: Key) {
    super(key);
    this.key = key;
  }
}
async function get<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path);
  } catch {
    throw new Unavailable("libraryFailed");
  }
  // the user's other computer, from the phone: without books, or off
  const remote = response.headers.get("x-library") === "remote";
  if (response.status === 503) throw new Unavailable(remote ? "noLibraryThere" : "noLibrary");
  if (response.status === 502) throw new Unavailable("libraryAway");
  if (response.status === 404) throw new Unavailable("notInLibrary");
  if (!response.ok) throw new Unavailable("libraryFailed");
  return (await response.json()) as T;
}

/** A size in bytes, in the page's language: "6.4 GB". */
function size(bytes: number): string {
  const big = bytes >= 1e9;
  try {
    return new Intl.NumberFormat(document.documentElement.lang || undefined, {
      style: "unit",
      unit: big ? "gigabyte" : "megabyte",
      maximumFractionDigits: big ? 1 : 0,
    }).format(bytes / (big ? 1e9 : 1e6));
  } catch {
    return `${Math.round(bytes / 1e6)} MB`;
  }
}

type Setup = SetupState & { canChoose: boolean };

const isRunning = (state: SetupState) => ["download", "unpack", "lookup", "original"].includes(state.step);
const percentOf = (state: SetupState) =>
  state.total ? Math.floor(((state.done ?? 0) / state.total) * 100) : 0;

/** What the setup is doing, in a line: "Downloading… 34% (2.3 GB of 6.9 GB)". */
function stepLine(state: SetupState): string {
  const percent = num(percentOf(state));
  if (state.step === "download")
    return t("setupDownloading", { percent, done: size(state.done ?? 0), total: size(state.total ?? 0) });
  if (state.step === "original")
    return state.original.phase === "download"
      ? t("originalFiles", { done: num(state.done ?? 0), total: num(state.total ?? 0) })
      : t("originalPreparing", { percent });
  return t(state.step === "unpack" ? "setupUnpacking" : "setupIndexing", { percent });
}

/** Where a page is, in the page's language: "Volume 1, page 728", "Page 45", "Introduction, page 3". */
export function placeName(place: Place): string {
  if (place.page === null) return place.label;
  if (place.volume !== null) return t("volumePage", { volume: num(place.volume), page: num(place.page) });
  if (place.label) return t("partPage", { part: place.label, page: num(place.page) });
  return t("pageOnly", { page: num(place.page) });
}

/** How many of the books' pages are kept. */
const PAGES_KEPT = 8;

export type LibraryHooks = {
  /** It's shown: what's in its way makes way (the Study drawer, the maximised chat). */
  opened(): void;
  closed(): void;
};

export class Library {
  #pane: HTMLElement;
  #toggle: HTMLButtonElement;
  #hooks: LibraryHooks;
  #saved: Saved = { recent: [] };
  #shelves: Shelf[] | null = null;
  #shelf: string | null = null;
  #query = "";
  #book: Book | null = null;
  #page: Page | null = null;
  #highlight: Highlight = {};
  /** The page turned to last: shown, or on its way. */
  #at = 0;
  /** The pages asked for lately, each by its address: the next one is there when it's turned to. */
  #pages = new Map<string, Promise<Page>>();
  /** Each view asked for counts: an older one answering late is dropped. */
  #asked = 0;

  #indicator: HTMLButtonElement | null;

  constructor(
    pane: HTMLElement,
    toggle: HTMLButtonElement,
    hooks: LibraryHooks,
    indicator: HTMLButtonElement | null = null,
  ) {
    this.#pane = pane;
    this.#toggle = toggle;
    this.#hooks = hooks;
    this.#indicator = indicator;
    // a setup under way (started before this page was loaded): followed in the bar
    indicator?.addEventListener("click", () => void this.showSetup());
    this.#track();
    pane.tabIndex = -1;
    try {
      const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
      if (kept && Array.isArray(kept.recent)) this.#saved = kept;
    } catch {
      // storage blocked or spoiled: start afresh
    }
    toggle.addEventListener("click", () => (this.isOpen ? this.close() : this.open()));
    pane.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !(event.target as HTMLElement).closest("input")) this.close();
    });
    // the library's button: its books, or (none on this computer) its setup. Out of reach (the Android app's
    // computer off, or Hifz closed there): looked for again every half minute, and when the page is shown again
    let again: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(again);
      get<Shelf[]>("/library/shelves")
        .then((shelves) => {
          this.#shelves = shelves;
          this.#missing = false;
          toggle.hidden = false;
          document.removeEventListener("visibilitychange", shown);
        })
        .catch(async (error: unknown) => {
          if (!(error instanceof Unavailable)) return;
          if (error.key === "noLibraryThere") return; // looked for again when the page is shown again
          if (error.key !== "noLibrary") {
            // out of sight: once it's shown again
            again = setTimeout(() => document.hidden || look(), 30_000);
            return;
          }
          const setup = await fetch("/library/setup").catch(() => null);
          if (!setup?.ok) return; // the phone: no setup there, the button stays away until a computer has the books
          this.#missing = true;
          toggle.hidden = false;
        });
    };
    const shown = () => {
      if (document.visibilityState === "visible" && toggle.hidden) look();
    };
    document.addEventListener("visibilitychange", shown);
    look();
  }

  /** No library on this computer: the button sets it up. */
  #missing = false;
  /** The setup is what's shown (its progress redrawn as it goes). */
  #inSetup = false;

  /** The setup: what it is, where it goes, the download as it goes. */
  async showSetup(state?: Setup) {
    this.#show();
    const asked = ++this.#asked;
    try {
      state ??= (await (await fetch("/library/setup")).json()) as Setup;
    } catch (error) {
      return this.#failed(error);
    }
    if (asked !== this.#asked) return;
    this.#inSetup = true;
    const post = async (what: string) => {
      const response = await fetch(`/library/setup/${what}`, { method: "POST" });
      if (response.ok) void this.showSetup((await response.json()) as Setup);
    };
    const link = (name: string, href: string) => {
      const a = make("a", "", name);
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.dir = "ltr";
      return a;
    };
    const body: HTMLElement[] = [];
    // the library here already: this is the offer of its books' own spelling
    const spelling = !this.#missing;
    const from = make("p", "lib-setup-small");
    if (spelling) {
      body.push(make("p", "lib-setup-intro", t("originalIntro")));
      from.append(t("originalFrom"), " ", link("Maktabati/shamela-vectors", state.original.page));
    } else {
      body.push(make("p", "lib-setup-intro", t("setupIntro")));
      from.append(t("setupFrom"), " ", link("Maktabati/shamela-bm25", state.page));
    }
    body.push(from);
    const running = isRunning(state);
    if (running) {
      const line = stepLine(state);
      const bar = make("progress", "lib-setup-bar");
      bar.max = state.total || 1;
      bar.value = state.done ?? 0;
      body.push(make("p", "lib-setup-step", line), bar, make("p", "lib-setup-small", t("setupKeepOpen")));
      body.push(button(t("stopDownload"), () => void post("stop"), "lib-setup-stop"));
      this.#track();
    } else if (state.step === "done" && (!spelling || state.original.here)) {
      body.push(make("p", "lib-setup-step", t(spelling ? "originalReady" : "libraryReady")));
      this.#ready();
    } else if (spelling) {
      body.push(
        make(
          "p",
          "",
          t("originalSize", { download: size(state.original.download), disk: size(state.original.size) }),
        ),
      );
      if (state.free !== null)
        body.push(make("p", "lib-setup-small", t("setupFree", { free: size(state.free) })));
      if (state.error) body.push(make("p", "lib-setup-error", t("setupFailed", { error: state.error })));
      const actions = make("div", "lib-setup-actions");
      actions.append(
        button(
          t(state.error ? "tryAgain" : "downloadLibrary"),
          () => void post("start?original=1"),
          "primary",
        ),
        button(t("backToBooks"), () => void this.showShelves()),
      );
      body.push(actions, make("p", "lib-setup-small", t("setupRights")));
    } else {
      const where = make("p", "lib-setup-where");
      const path = make("code", "", state.folder);
      path.dir = "ltr";
      where.append(t("setupFolder"), " ", path);
      body.push(
        make(
          "p",
          "",
          t("setupSize", { download: size(state.download), disk: size(state.size), need: size(state.need) }),
        ),
        where,
      );
      if (state.free !== null)
        body.push(make("p", "lib-setup-small", t("setupFree", { free: size(state.free) })));
      if (state.error) body.push(make("p", "lib-setup-error", t("setupFailed", { error: state.error })));
      // the books' own spelling too, asked for here (ticked: most will want it)
      const choice = make("label", "lib-setup-choice");
      const tick = make("input");
      tick.type = "checkbox";
      tick.checked = true;
      choice.append(
        tick,
        " ",
        t("originalChoice", { download: size(state.original.download), disk: size(state.original.size) }),
      );
      const actions = make("div", "lib-setup-actions");
      actions.append(
        button(
          t(state.error ? "tryAgain" : "downloadLibrary"),
          () => void post(tick.checked ? "start?original=1" : "start"),
          "primary",
        ),
      );
      if (state.canChoose) actions.append(button(t("chooseFolder"), () => void post("choose")));
      body.push(choice, actions, make("p", "lib-setup-small", t("setupRights")));
    }
    this.#draw([make("div", "lib-setup", "")].map((box) => (box.append(...body), box)));
  }

  /**
   * While it's set up (the pane open or not): its progress in the bar's indicator, and on the setup page when
   * that's shown, every second until it's done or stopped.
   */
  #track() {
    if (this.#tracking) return;
    const look = () =>
      fetch("/library/setup")
        .then((response) => (response.ok ? (response.json() as Promise<Setup>) : null))
        .then((state) => {
          if (!state) {
            // no setup here (the phone): nothing to follow
            clearInterval(this.#tracking);
            this.#tracking = undefined;
            return;
          }
          const running = isRunning(state);
          this.#indicate(running ? state : null);
          if (!running) {
            clearInterval(this.#tracking);
            this.#tracking = undefined;
            if (state.step === "done") this.#ready();
          }
          if (this.isOpen && this.#inSetup) void this.showSetup(state);
        })
        .catch(() => {});
    this.#tracking = setInterval(() => void look(), 1000);
    void look();
  }
  #tracking: ReturnType<typeof setInterval> | undefined;

  /** The bar's indicator: how far the library's setup is, a press away from its page; hidden when idle. */
  #indicate(state: Setup | null) {
    const chip = this.#indicator;
    if (!chip) return;
    chip.hidden = state === null;
    if (!state) return;
    const line = stepLine(state);
    chip.title = line;
    chip.setAttribute("aria-label", line);
    chip.style.setProperty("--done", String(percentOf(state) / 100));
    chip.querySelector(".lib-progress-text")!.textContent = `${num(percentOf(state))}%`;
  }

  /** Set up: the server opens it once the config names it (in a second or two); then its shelves. */
  #ready() {
    let tries = 0;
    const spelling = !this.#missing;
    this.#pages.clear(); // in the other spelling
    const look = () =>
      get<Shelf[]>("/library/shelves")
        .then((shelves) => {
          this.#shelves = shelves;
          this.#missing = false;
          if (!this.isOpen || !this.#inSetup) return;
          // back to the page being read (now in the books' own spelling), else the shelves
          if (this.#book) void this.openBook(this.#book.id, this.#page?.index ?? 0);
          else void this.showShelves();
        })
        .catch(() => {
          if (++tries < 20) setTimeout(look, 1000);
        });
    // the server reopens the library once the config is written again (it looks every 1.5 s)
    setTimeout(look, spelling ? 3000 : 1000);
  }

  get isOpen() {
    return !this.#pane.hidden;
  }

  /** Opens where you were: the book and page you left, else the shelves. */
  open() {
    this.#show();
    if (this.#missing) void this.showSetup();
    else if (this.#book) this.#drawBook();
    else if (this.#saved.book !== undefined) void this.openBook(this.#saved.book, this.#saved.page ?? 0);
    else void this.showShelves();
  }

  close() {
    if (!this.isOpen) return;
    this.#pane.hidden = true;
    this.#toggle.setAttribute("aria-pressed", "false");
    this.maximized = false;
    this.#hooks.closed();
  }

  get maximized() {
    return document.body.classList.contains("library-max");
  }

  set maximized(on: boolean) {
    document.body.classList.toggle("library-max", on);
    const b = this.#pane.querySelector<HTMLButtonElement>(".lib-max");
    if (b) this.#maxButton(b);
  }

  /** A passage the companion cited: its book at its page, it (and the words quoted) highlighted. */
  async openPassage(id: number, quote = "") {
    this.#show();
    const asked = ++this.#asked;
    this.#draw([make("p", "hint", "…")]);
    try {
      const at = await get<{ book: number; page: number }>(`/library/passage/${id}`);
      if (asked !== this.#asked) return;
      this.#pageAt(at.book, at.page).catch(() => {}); // beside the book: asked for again, and said if it fails
      await this.openBook(at.book, at.page, { passage: id, quote });
    } catch (error) {
      if (asked === this.#asked) this.#failed(error);
    }
  }

  async openBook(id: number, page = 0, highlight: Highlight = {}) {
    this.#show();
    this.#inSetup = false;
    const asked = ++this.#asked;
    try {
      if (this.#book?.id !== id) {
        this.#draw([make("p", "hint", "…")]);
        const book = await get<Book>(`/library/book/${id}`);
        if (asked !== this.#asked) return;
        this.#book = book;
        this.#saved.recent = [id, ...this.#saved.recent.filter((r) => r !== id)].slice(0, 12);
      }
      await this.#goPage(page, highlight, asked);
    } catch (error) {
      if (asked === this.#asked) this.#failed(error);
    }
  }

  /** The page before (-1) or after (+1). */
  turn(step: number) {
    if (!this.#book || !this.#page) return;
    const next = this.#at + step;
    if (next >= 0 && next < this.#book.pages.length) void this.#goPage(next, {}, ++this.#asked);
  }

  /** The arrows turn the book's pages while it's open (the next page on the left, as in the mushaf). */
  key(event: KeyboardEvent): boolean {
    if (!this.isOpen || !this.#page) return false;
    if (event.key === "ArrowLeft") this.turn(1);
    else if (event.key === "ArrowRight") this.turn(-1);
    else return false;
    return true;
  }

  async showShelves(shelf: string | null = this.#shelf, query = this.#query) {
    this.#show();
    this.#inSetup = false;
    this.#book = null;
    this.#page = null;
    this.#shelf = shelf;
    this.#query = query;
    const asked = ++this.#asked;
    try {
      this.#shelves ??= await get<Shelf[]>("/library/shelves");
      const books = query.trim()
        ? await get<BookInfo[]>(`/library/books?q=${encodeURIComponent(query)}`)
        : shelf
          ? await get<BookInfo[]>(`/library/books?category=${encodeURIComponent(shelf)}`)
          : this.#saved.recent.length > 0
            ? await get<BookInfo[]>(`/library/books?ids=${this.#saved.recent.join(",")}`)
            : [];
      if (asked !== this.#asked) return;
      this.#drawShelves(books);
    } catch (error) {
      if (asked === this.#asked) this.#failed(error);
    }
  }

  #show() {
    if (this.isOpen) return;
    this.#pane.hidden = false;
    this.#toggle.setAttribute("aria-pressed", "true");
    this.#hooks.opened();
  }

  #keep() {
    if (this.#book && this.#page) {
      this.#saved.book = this.#book.id;
      this.#saved.page = this.#page.index;
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(this.#saved));
    } catch {
      // storage blocked: this visit only
    }
  }

  #maxButton(b: HTMLButtonElement) {
    const label = t(this.maximized ? "restoreLibrary" : "maximizeLibrary");
    b.innerHTML = icon(this.maximized ? "restore" : "maximize");
    b.setAttribute("aria-label", label);
    b.title = label;
    b.setAttribute("aria-pressed", String(this.maximized));
  }

  /** The head (back to the mushaf, the title, what the view adds, bigger) above the view's body. */
  #draw(
    body: HTMLElement[],
    title: HTMLElement[] = [make("strong", "", t("library"))],
    tools: HTMLElement[] = [],
  ) {
    const head = make("div", "lib-head");
    const max = button("", () => (this.maximized = !this.maximized), "icon lib-max");
    this.#maxButton(max);
    const heading = make("div", "lib-title");
    heading.append(...title);
    head.append(
      button(t("backToMushaf"), () => this.close(), "icon", "close"),
      heading,
      ...tools,
      max,
    );
    const scroller = make("div", "lib-body");
    scroller.append(...body);
    this.#pane.replaceChildren(head, scroller);
    return scroller;
  }

  #failed(error: unknown) {
    const key = error instanceof Unavailable ? error.key : "libraryFailed";
    // a citation or a book asked for, with no library here: its setup
    if (key === "noLibrary" && this.#missing) return void this.showSetup();
    if (!(error instanceof Unavailable)) console.error(error);
    this.#draw([make("p", "hint", t(key))]);
  }

  #drawShelves(books: BookInfo[]) {
    const view = this.#shelfView(books);
    // typed in the box: the list under it changes, the box stays (a phone's keyboard may be in the middle of a word)
    const old = this.#pane.querySelector(".lib-shelf-view");
    const typed = this.#pane.querySelector<HTMLInputElement>(".lib-find");
    if (old && typed?.value === this.#query) {
      old.replaceWith(view);
      this.#keep();
      return;
    }
    const find = make("input", "lib-find");
    find.type = "search";
    find.placeholder = t("findBook");
    find.value = this.#query;
    let timer = 0;
    find.addEventListener("input", () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => void this.showShelves(this.#shelf, find.value), 250);
    });
    this.#draw([find, view]);
    this.#keep();
  }

  /** The shelves, and the books on the one chosen or found. */
  #shelfView(books: BookInfo[]): HTMLElement {
    const shelves = make("nav", "lib-shelves");
    const shelfButton = (name: string | null, label: string, count?: number) => {
      const b = button(label, () => void this.showShelves(name, ""), "lib-shelf");
      if (count !== undefined) b.append(make("span", "lib-count", num(count)));
      b.setAttribute("aria-pressed", String(!this.#query && this.#shelf === name));
      return b;
    };
    shelves.append(shelfButton(null, t("recentBooks")));
    for (const shelf of this.#shelves ?? [])
      shelves.append(arabic(shelfButton(shelf.name, shelf.name, shelf.books)));

    const list = make("div", "lib-books");
    const heading = this.#query ? t("booksFound", { n: books.length }) : (this.#shelf ?? t("recentBooks"));
    list.append(arabic(make("h2", "", heading)));
    if (books.length === 0)
      list.append(make("p", "hint", t(this.#query ? "noBooks" : this.#shelf ? "noBooks" : "noRecentBooks")));
    for (const book of books) {
      const row = make("button", "lib-book");
      row.type = "button";
      row.append(arabic(make("strong", "", book.title)), arabic(make("span", "muted", book.author)));
      row.addEventListener(
        "click",
        () => void this.openBook(book.id, book.id === this.#saved.book ? (this.#saved.page ?? 0) : 0),
      );
      list.append(row);
    }
    const shelfView = make("div", "lib-shelf-view");
    shelfView.append(shelves, list);
    return shelfView;
  }

  async #goPage(index: number, highlight: Highlight, asked: number) {
    const book = this.#book!;
    this.#at = index;
    try {
      const page = await this.#pageAt(book.id, index);
      if (asked !== this.#asked) return;
      this.#page = page;
      this.#highlight = highlight;
      this.#drawBook();
      this.#keep();
      // the next one, most likely turned to: from a computer over the network, it takes a moment
      if (index + 1 < book.pages.length) this.#pageAt(book.id, index + 1).catch(() => {});
    } catch (error) {
      if (asked === this.#asked) {
        this.#at = this.#page?.index ?? index;
        this.#failed(error);
      }
    }
  }

  /** A book's page, kept for a while (the last PAGES_KEPT). */
  #pageAt(book: number, index: number): Promise<Page> {
    const address = `/library/book/${book}/page/${index}`;
    let page = this.#pages.get(address);
    if (!page) {
      page = get<Page>(address);
      page.catch(() => this.#pages.delete(address)); // asked again next time
    }
    this.#pages.delete(address);
    this.#pages.set(address, page); // the latest last
    if (this.#pages.size > PAGES_KEPT) this.#pages.delete(this.#pages.keys().next().value!);
    return page;
  }

  #drawBook(searching = false) {
    const book = this.#book!;
    const page = this.#page;
    const title = [
      arabic(make("strong", "", book.title)),
      arabic(make("span", "muted lib-author", book.author)),
    ];
    const tools = [
      button(t("allBooks"), () => void this.showShelves(), "icon lib-shelves-button", "book"),
      button(t("searchBook"), () => this.#drawBook(!searching), "icon", "search"),
    ];
    tools[1].setAttribute("aria-pressed", String(searching));
    if (searching) {
      const body = this.#draw([this.#searchBox()], title, tools);
      body.querySelector("input")?.focus();
      return;
    }
    if (!page) {
      this.#draw([make("p", "hint", "…")], title, tools);
      return;
    }

    const text = make("div", "lib-page");
    text.lang = "ar";
    text.dir = "rtl";
    text.append(...this.#pageText(page));
    this.#swipe(text);
    const marked = Boolean(this.#highlight.quote || this.#highlight.passage !== undefined);
    const body = this.#draw(
      [
        text,
        this.#pager(book, page),
        ...(marked ? [make("p", "hint", t("quoteMarked"))] : []),
        page.original ? make("p", "hint", t("sourceNoteOriginal")) : this.#normalizedNote(),
      ],
      title,
      tools,
    );
    const mark = body.querySelector("mark, .lib-cited");
    if (mark) mark.scrollIntoView({ block: "center" });
    else body.scrollTop = 0;
    this.#pane.focus({ preventScroll: true });
  }

  /** Under a page in the index's spelling: what it is, and the offer of the books' own. */
  #normalizedNote(): HTMLElement {
    const note = make("p", "hint", t("sourceNote"));
    note.append(
      " ",
      button(t("getOriginal"), () => void this.showSetup(), "lib-get-original"),
    );
    return note;
  }

  /** The page's text, the cited passage tinted and the quoted words marked. */
  #pageText(page: Page): Node[] {
    const cited = page.passages.find((p) => p.id === this.#highlight.passage);
    // passages are cut anywhere, even in a word: the tint takes whole words
    let citedAt: [number, number] | null = null;
    if (cited) {
      let [start, end] = [cited.start, cited.end];
      while (start > 0 && /\S/.test(page.text[start - 1])) start--;
      while (end < page.text.length && /\S/.test(page.text[end])) end++;
      citedAt = [start, end];
    }
    const quote = this.#highlight.quote;
    const quoted = quote
      ? (findQuote(page.text, quote, citedAt?.[0] ?? 0) ?? findQuote(page.text, quote))
      : null;
    const cuts = [...new Set([0, ...(citedAt ?? []), ...(quoted ?? []), page.text.length])].sort(
      (a, b) => a - b,
    );
    const nodes: Node[] = [];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const [from, to] = [cuts[k], cuts[k + 1]];
      let run: Node = document.createTextNode(page.text.slice(from, to));
      if (quoted && from >= quoted[0] && to <= quoted[1]) {
        const mark = make("mark");
        mark.append(run);
        run = mark;
      }
      if (citedAt && from >= citedAt[0] && to <= citedAt[1]) {
        const span = make("span", "lib-cited");
        span.append(run);
        run = span;
      }
      nodes.push(run);
    }
    return nodes;
  }

  /** Under the page: the arrows (in the book's order, the next on the left) and where it is, to go elsewhere. */
  #pager(book: Book, page: Page) {
    const bar = make("div", "lib-pager");
    bar.dir = "rtl";
    const previous = button(t("previousPage"), () => this.turn(-1), "icon", "chevronRight");
    const next = button(t("nextPage"), () => this.turn(1), "icon", "chevronLeft");
    previous.disabled = page.index === 0;
    next.disabled = page.index === book.pages.length - 1;
    const where = button(
      placeName(page.place),
      () => {
        bar.replaceWith(this.#goTo(book, page));
        this.#pane.querySelector<HTMLInputElement>(".lib-goto input")?.focus();
      },
      "lib-where",
    );
    where.title = t("goToPage");
    bar.dir = "rtl";
    where.dir = "auto";
    bar.append(previous, where, next);
    return bar;
  }

  /** Go to a volume and page: the first page there, or the nearest after it. */
  #goTo(book: Book, page: Page) {
    const form = make("form", "lib-goto");
    const volumes = [...new Set(book.pages.map((p) => p.volume).filter((v): v is number => v !== null))];
    let volume: HTMLSelectElement | null = null;
    if (volumes.length > 1) {
      volume = make("select");
      volume.setAttribute("aria-label", t("volume"));
      for (const v of volumes) {
        const option = make("option", "", t("volumeN", { n: num(v) }));
        option.value = String(v);
        option.selected = v === page.place.volume;
        volume.append(option);
      }
      form.append(volume);
    }
    const number = make("input");
    number.type = "number";
    number.min = "1";
    number.inputMode = "numeric";
    number.setAttribute("aria-label", t("pageNumber"));
    number.placeholder = t("pageNumber");
    if (page.place.page !== null) number.value = String(page.place.page);
    form.append(number, make("button", "", t("go")));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const v = volume ? Number(volume.value) : null;
      const p = Number(number.value);
      const inVolume = book.pages
        .map((place, index) => ({ place, index }))
        .filter(({ place }) => v === null || place.volume === v);
      const found =
        inVolume.find(({ place }) => place.page !== null && place.page >= p) ?? inVolume.at(-1) ?? null;
      if (found) void this.#goPage(found.index, {}, ++this.#asked);
      else this.#drawBook();
    });
    form.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        this.#drawBook();
      }
    });
    return form;
  }

  #searchBox() {
    const box = make("div", "lib-search");
    const form = make("form");
    const input = make("input");
    input.type = "search";
    input.placeholder = t("searchBook");
    input.lang = "ar";
    input.dir = "auto";
    form.append(input, make("button", "", t("search")));
    const results = make("div", "lib-hits");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const query = input.value.trim();
      if (!query || !this.#book) return;
      results.replaceChildren(make("p", "hint", "…"));
      const asked = ++this.#asked;
      try {
        const hits = await get<Hit[]>(`/library/book/${this.#book.id}/search?q=${encodeURIComponent(query)}`);
        if (asked !== this.#asked) return;
        results.replaceChildren(
          make("p", "hint", hits.length ? t("pagesFound", { n: hits.length }) : t("notInBook")),
          ...(hits.length >= 100 ? [make("p", "hint", t("firstHundred"))] : []),
        );
        for (const hit of hits) {
          const row = make("button", "lib-hit");
          row.type = "button";
          const place = this.#book.pages[hit.page];
          row.append(
            make("span", "lib-hit-place", place ? placeName(place) : ""),
            arabic(make("span", "", hit.snippet)),
          );
          row.addEventListener(
            "click",
            () => void this.#goPage(hit.page, { passage: hit.passage, quote: query }, ++this.#asked),
          );
          results.append(row);
        }
      } catch (error) {
        if (asked === this.#asked)
          results.replaceChildren(
            make("p", "hint", t(error instanceof Unavailable ? error.key : "libraryFailed")),
          );
      }
    });
    box.append(form, results);
    return box;
  }

  /** A swipe turns the page: towards the right, the next one (the book opens to the left). */
  #swipe(el: HTMLElement) {
    let start: { x: number; y: number } | null = null;
    el.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse") start = { x: e.clientX, y: e.clientY };
    });
    el.addEventListener("pointerup", (e) => {
      if (!start) return;
      const [dx, dy] = [e.clientX - start.x, e.clientY - start.y];
      start = null;
      if (Math.abs(dx) > 60 && Math.abs(dy) < Math.abs(dx) / 2) this.turn(dx > 0 ? 1 : -1);
    });
    el.addEventListener("pointercancel", () => (start = null));
  }
}
