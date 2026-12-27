// The place picker, opened from the sura name in the bar: one search box for a sura (by its Arabic or English
// name, or its number), a page, a juz or a verse. A number offers all three that exist ("12": sura 12, page 12,
// juz 12); "2:255" is that verse; Arabic words also find the verses that contain them, in the
// mushaf's spelling or today's (src/quran.ts search). Arrow keys move, Enter goes, Escape or a click elsewhere closes. Built
// with text only.
//
// The microphone finds a verse by its recitation, on this device (./tilawa.ts): it tells the places it could be,
// narrowing down in the list (src/fitting.ts), then the one it is, which opens. A tap on a candidate opens it
// sooner. The recitation is never sent anywhere: where this device can't listen, there's no microphone. Bars that
// follow the voice show that it's heard.

import { showVoice } from "./voice.ts";
import { nameMatches, normalizeArabic, parseRef, type Quran, type Verse } from "../../src/quran.ts";
import { fitting } from "../../src/fitting.ts";
import { num, suraName, t } from "./i18n.ts";
import { type TilawaListener, VOICE as AS_IT_IS } from "./tilawa.ts";

type Choice = {
  /** A sura's number, shown as a small label before its name. */
  number?: string;
  label: string;
  detail: string;
  arabic?: string;
  /** A verse's words, as the mushaf writes them: a line of their own under the label. */
  words?: string;
  go: () => void;
  current?: boolean;
};

/** Arabic-Indic digits typed (٢٥٥) read as numbers too. */
const asNumber = (text: string) => {
  const western = text.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  return /^\d{1,3}$/.test(western) ? Number(western) : null;
};

/** Western digits in a translated text as the page writes numbers. */
const digits = (text: string) => text.replace(/\d+/g, (d) => num(Number(d)));

/** Verses listed for words typed or recited; more are counted, not shown. */
const VERSES_SHOWN = 30;
/** How long after the last letter the closest verses are looked for, when none matches exactly. */
const CLOSEST_MS = 200;
/** How long the microphone listens before it gives up (a verse is found in seconds). */
const LISTEN_S = 30;

/** A recitation being listened to: `stop` lets go of what it uses. */
interface Listening {
  stopped: boolean;
  stop: () => void;
}

export class PlacePicker {
  #quran: Quran;
  #box: HTMLElement;
  #input: HTMLInputElement;
  #list: HTMLElement;
  /** The voice as the microphone hears it, a bar a moment, the latest last. */
  #voice: HTMLElement;
  #status: HTMLElement;
  #mic: HTMLButtonElement;
  #button: HTMLButtonElement;
  #choices: Choice[] = [];
  #active = 0;
  #goPage: (page: number) => void;
  #goVerse: (sura: number, aya: number) => void;
  #currentSura: () => number;
  /** The wait before the closest verses are looked for. */
  #soon = 0;
  #listening: Listening | null = null;
  /** Listening on this device, where it can. */
  #tilawa: Promise<TilawaListener | null>;
  /** The microphone is about to be used here. */
  #opened: () => void;

  constructor(
    quran: Quran,
    box: HTMLElement,
    button: HTMLButtonElement,
    go: { page: (page: number) => void; verse: (sura: number, aya: number) => void },
    currentSura: () => number,
    tilawa: Promise<TilawaListener | null> = Promise.resolve(null),
    opened: () => void = () => {},
  ) {
    this.#quran = quran;
    this.#box = box;
    this.#button = button;
    this.#input = box.querySelector("input")!;
    this.#list = box.querySelector(".picker-list")!;
    this.#voice = box.querySelector(".picker-voice")!;
    this.#status = box.querySelector(".picker-status")!;
    this.#mic = box.querySelector(".picker-mic")!;
    this.#goPage = go.page;
    this.#goVerse = go.verse;
    this.#currentSura = currentSura;
    this.#tilawa = tilawa;
    this.#opened = opened;
    this.#input.placeholder = t("findPlace");
    this.#input.setAttribute("aria-label", t("findPlace"));
    this.#drawMic();
    button.addEventListener("click", () => (box.hidden ? this.open() : this.close()));
    this.#input.addEventListener("input", () => {
      this.#stopListening();
      this.#active = 0;
      this.#draw(true);
    });
    this.#input.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        this.#active = (this.#active + step + this.#choices.length) % Math.max(1, this.#choices.length);
        this.#mark();
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (this.#soon) this.#draw(); // what's typed, not the list before it
        this.#choose(this.#active);
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.close();
        button.focus();
      }
    });
    this.#mic.addEventListener("click", () => {
      if (this.#listening) this.#stopListening();
      else void this.#startListening();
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
    this.#say("");
    this.#draw();
    this.#input.focus();
    this.#list.querySelector(".current")?.scrollIntoView({ block: "center" });
    // the microphone shows where this device listens
    if (this.#mic.hidden) void this.#tilawa.then((here) => (this.#mic.hidden = !here));
  }

  close(): void {
    clearTimeout(this.#soon);
    this.#soon = 0;
    this.#stopListening();
    this.#box.hidden = true;
    this.#button.setAttribute("aria-expanded", "false");
  }

  #choose(index: number): void {
    const choice = this.#choices[index];
    if (!choice) return;
    this.close();
    choice.go();
  }

  #verse(v: Verse, query = ""): Choice {
    const info = this.#quran.data.suras[v.sura - 1];
    return {
      label: `${suraName(info)} ${num(v.aya)}`,
      detail: "",
      words: this.#quran.excerpt(v.index, query),
      go: () => this.#goVerse(v.sura, v.aya),
    };
  }

  /** The choices for what's typed. `typing`: the closest verses, slower to find, wait for a pause. */
  #draw(typing = false): void {
    clearTimeout(this.#soon);
    this.#soon = 0;
    const q = this.#quran;
    const query = this.#input.value.trim();
    const n = asNumber(query);
    const ref = parseRef(query);
    const choices: Choice[] = [];
    let more = 0;
    let close = false;
    const sura = (k: number): Choice => {
      const info = q.data.suras[k - 1];
      return {
        number: num(k),
        label: suraName(info),
        arabic: info.name,
        detail: digits(t("versesCount", { n: info.ayas })),
        go: () => this.#goPage(q.pageOf(k, 1)),
        current: k === this.#currentSura(),
      };
    };
    if (ref && q.valid(ref.sura, ref.from)) {
      choices.push(this.#verse(q.verse(q.index(ref.sura, ref.from))));
    } else if (n !== null) {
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
          nameMatches(info.name, query) ||
          (latin &&
            `${info.tname}${info.ename}`
              .toLowerCase()
              .replace(/[^a-z]/g, "")
              .includes(latin));
        if (matches) choices.push(sura(k));
      }
      // the verses with these words: two letters at least, else nearly every verse
      if (arabic.replace(/ /g, "").length >= 2) {
        const found = q.search(query, VERSES_SHOWN, typing);
        if (typing && !found.total) {
          this.#soon = window.setTimeout(() => this.#draw(), CLOSEST_MS);
          if (!choices.length) return; // the list stays as it is meanwhile
        }
        for (const v of found.verses) choices.push(this.#verse(v, query));
        more = found.total - found.verses.length;
        close = found.close;
        // no sura and no verse as typed: the suras whose name is a mistake away, first
        if (choices.length === found.verses.length && (close || !found.total))
          choices.unshift(
            ...q.data.suras.flatMap((info, k) => (nameMatches(info.name, query, true) ? [sura(k + 1)] : [])),
          );
      }
    }
    // with nothing typed, start on the sura shown
    if (!query) this.#active = Math.max(0, this.#currentSura() - 1);
    this.#say(close ? t("closest") : "");
    this.#show(choices, query ? t("noPlace") : "", more);
  }

  /** The choices in the list; `empty` is said when there are none, `more` counts the verses not shown. */
  #show(choices: Choice[], empty: string, more = 0): void {
    this.#choices = choices;
    this.#list.replaceChildren(
      ...choices.map((choice, index) => {
        const item = document.createElement("div");
        item.className = `picker-item${choice.current ? " current" : ""}${choice.words ? " verse" : ""}`;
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
        if (choice.words) {
          const words = item.appendChild(document.createElement("span"));
          words.className = "picker-words";
          words.lang = "ar";
          words.dir = "rtl";
          words.textContent = choice.words;
        }
        return item;
      }),
    );
    const note = (text: string) => {
      const p = this.#list.appendChild(document.createElement("p"));
      p.className = "picker-empty";
      p.textContent = text;
    };
    if (more > 0) note(digits(t("moreVerses", { n: more })));
    if (choices.length === 0 && empty) note(empty);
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

  #say(text: string): void {
    this.#status.textContent = text;
    this.#status.hidden = !text;
  }

  #drawMic(): void {
    const on = this.#listening !== null;
    const label = t(on ? "stopReciting" : "recite");
    this.#mic.classList.toggle("on", on);
    this.#mic.title = label;
    this.#mic.setAttribute("aria-label", label);
    this.#mic.setAttribute("aria-pressed", String(on));
  }

  /**
   * Listens to the recitation (the page asks for the microphone the first time) until one verse is left,
   * LISTEN_S pass, or it's stopped (the microphone again, typing, closing).
   */
  async #startListening(): Promise<void> {
    if (this.#listening) return;
    const listening: Listening = { stopped: false, stop: () => {} };
    this.#listening = listening;
    this.#opened();
    this.#input.value = "";
    this.#active = 0;
    this.#drawMic();
    this.#show([], "");
    const here = await this.#tilawa;
    if (!here || listening.stopped) return;
    if (!here.loaded) this.#say(t("reciteLoading"));
    try {
      await here.load();
      if (listening.stopped) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: AS_IT_IS });
      const quiet = showVoice(stream, this.#voice);
      listening.stop = () => {
        quiet();
        for (const track of stream.getTracks()) track.stop();
      };
      if (listening.stopped) return listening.stop();
      this.#say(t("listening"));
      await this.#find(here, stream, listening);
    } catch (error) {
      if (listening.stopped) return;
      this.#stopListening();
      this.#say(t("reciteFailed", { error: (error as Error).message }));
      return;
    }
    if (listening.stopped) return;
    // time's up: the candidates stay, to pick from
    const left = this.#choices.length;
    this.#stopListening();
    if (left === 0) this.#say(t("notHeard"));
  }

  /** The verse is known: it opens. */
  #found(verse: Verse): void {
    this.close();
    this.#goVerse(verse.sura, verse.aya);
  }

  /** The verses it could be so far, drawn again only when they change. */
  #candidates(verses: Verse[], total: number, listed: string): string {
    const now = verses.map((v) => v.index).join(" ");
    if (now !== listed)
      this.#show(
        verses.map((v) => this.#verse(v)),
        "",
        total - verses.length,
      );
    this.#say(total ? digits(t("versesFit", { n: total })) : t("listening"));
    return now;
  }

  /** The recitation heard on this device, until its verse is found or time's up. */
  async #find(here: TilawaListener, stream: MediaStream, listening: Listening): Promise<void> {
    let listed = "";
    let behind = 0;
    let failed: ((error: Error) => void) | null = null;
    const failure = new Promise<never>((_, reject) => (failed = reject));
    const q = this.#quran;
    const stop = await here.find(stream, {
      places: (spans, sure) => {
        if (listening.stopped) return;
        if (sure) return this.#found(q.verse(q.index(spans[0].from.surah, spans[0].from.ayah)));
        const { verses, total } = fitting(q, spans, VERSES_SHOWN);
        // too little heard to tell: what's listed stays
        if (total) listed = this.#candidates(verses, total, listed);
      },
      behind: (ms) => (behind = ms),
      failed: (error) => failed!(error),
    });
    const free = listening.stop;
    listening.stop = () => {
      free();
      void stop();
    };
    if (listening.stopped) return listening.stop();
    // a slow device is still hearing what was said before the end
    const over = Date.now() + LISTEN_S * 1000;
    const wait = async () => {
      while (!listening.stopped && Date.now() - behind < over)
        await new Promise((resolve) => setTimeout(resolve, 300));
    };
    await Promise.race([wait(), failure]);
  }

  #stopListening(): void {
    const listening = this.#listening;
    if (!listening) return;
    listening.stopped = true;
    listening.stop();
    this.#listening = null;
    this.#drawMic();
    this.#say("");
  }
}
