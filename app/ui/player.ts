// The recitation player: a slim row under the bar, opened with "Listen". It reads from the selected verse (or
// the page's first) verse after verse, the verse being read highlighted in the mushaf and the page turned
// as it goes; repeat reads one verse again and again, or the page from its start. The audio is one file per
// sura on mp3quran's CDN; a verse is played by seeking to its timing (src/recitation.ts), checked about ten
// times a second. The reciter and the repeat are kept in the browser. A sura can be kept on the device, to
// listen offline (src/server/offline.ts): its file is played from there then.

import type { Quran } from "../../src/quran.ts";
import type { OfflineState } from "../../src/server/offline.ts";
import {
  audioUrl,
  nextVerse,
  RECITERS,
  verseAt,
  verseSpan,
  type Reciter,
  type Repeat,
  type Timings,
} from "../../src/recitation.ts";
import { isArabic, num, suraName, t, type Key } from "./i18n.ts";
import { icon } from "./icons.ts";
import type { MushafReader } from "./reader.ts";

const KEY = "hifz.player";
const REPEATS: [Repeat, Key][] = [
  ["off", "repeatOff"],
  ["verse", "repeatVerse"],
  ["page", "repeatPage"],
];

export class Player {
  #quran: Quran;
  #reader: MushafReader;
  #row: HTMLElement;
  #toggle: HTMLButtonElement;
  #audio = new Audio();
  #playButton: HTMLButtonElement;
  #label: HTMLElement;
  #progress: HTMLElement;
  #error: HTMLElement;
  #reciter: Reciter = RECITERS[0];
  #repeat: Repeat = "off";
  #timings = new Map<string, Promise<Timings>>();
  /** The verse being read (index in the mushaf), and the page (range) it started on, for "repeat page". */
  #verse: number | null = null;
  #range = { first: 0, last: 0 };
  /** The sura whose file is loaded. */
  #sura = 0;
  #ticker: ReturnType<typeof setInterval> | undefined;
  /** Waiting for the timings or the audio: the play button spins (its first time, a reciter's timings are
   * fetched, and a sura's file must load before it plays). */
  #loading = false;
  /** Counts the plays asked for: one asked before the last is done loading is dropped. */
  #request = 0;
  /** The suras kept on the device, and the download under way (null: the server keeps none). */
  #offline: OfflineState | null = null;
  #save: HTMLButtonElement;
  #watching: ReturnType<typeof setTimeout> | undefined;

  constructor(quran: Quran, reader: MushafReader, row: HTMLElement, toggle: HTMLButtonElement) {
    this.#quran = quran;
    this.#reader = reader;
    this.#row = row;
    this.#toggle = toggle;
    try {
      const kept = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { reciter?: string; repeat?: Repeat };
      this.#reciter = RECITERS.find((r) => r.id === kept.reciter) ?? RECITERS[0];
      if (REPEATS.some(([r]) => r === kept.repeat)) this.#repeat = kept.repeat!;
    } catch {
      // nothing kept, or storage blocked
    }
    this.#audio.preload = "auto";
    this.#audio.addEventListener("play", () => this.#drawPlaying());
    this.#audio.addEventListener("playing", () => this.#setLoading(false));
    this.#audio.addEventListener("waiting", () => this.#setLoading(!this.#audio.paused)); // buffering
    this.#audio.addEventListener("pause", () => this.#setLoading(false));
    this.#audio.addEventListener("error", () => {
      if (!this.#audio.getAttribute("src")) return;
      this.#setLoading(false);
      this.#error.hidden = false;
      this.#stopTicking();
      this.#drawPlaying();
    });

    // the row: play, the verse, its progress, the reciter, the repeat, close
    this.#playButton = this.#button("play", "play", () => this.#togglePlay());
    this.#playButton.classList.add("play");
    this.#label = document.createElement("span");
    this.#label.className = "player-verse";
    this.#progress = document.createElement("span");
    this.#progress.className = "player-progress";
    this.#progress.append(document.createElement("span"));
    const reciter = document.createElement("select");
    reciter.className = "player-reciter";
    reciter.setAttribute("aria-label", t("reciter"));
    reciter.title = t("reciter");
    for (const r of RECITERS) reciter.add(new Option(isArabic() ? r.name.ar : r.name.en, r.id));
    reciter.value = this.#reciter.id;
    reciter.addEventListener("change", () => {
      this.#reciter = RECITERS.find((r) => r.id === reciter.value) ?? RECITERS[0];
      this.#keep();
      // the same verse, read by the other reciter
      const playing = !this.#audio.paused && this.#verse !== null;
      this.#sura = 0;
      if (playing) void this.#playFrom(this.#verse!, false);
      else this.#warmUp();
      this.#drawSave();
    });
    this.#save = document.createElement("button");
    this.#save.type = "button";
    this.#save.className = "icon player-save";
    this.#save.addEventListener("click", () => void this.#saveClicked());
    const repeat = document.createElement("div");
    repeat.className = "modes player-repeat";
    repeat.setAttribute("role", "group");
    for (const [mode, label] of REPEATS) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = t(label);
      b.dataset.repeat = mode;
      b.setAttribute("aria-pressed", String(mode === this.#repeat));
      b.addEventListener("click", () => {
        this.#repeat = mode;
        this.#keep();
        for (const other of repeat.querySelectorAll("button"))
          other.setAttribute("aria-pressed", String(other === b));
        // "repeat page" from here: the page shown now
        if (mode === "page" && this.#verse !== null) this.#range = this.#pageRange(this.#verse);
      });
      repeat.append(b);
    }
    this.#error = document.createElement("span");
    this.#error.className = "player-error";
    this.#error.textContent = t("audioFailed");
    this.#error.hidden = true;
    const close = this.#button("close", "closePlayer", () => this.close());
    row.replaceChildren(
      this.#playButton,
      this.#label,
      this.#progress,
      this.#error,
      reciter,
      this.#save,
      repeat,
      close,
    );
    this.#save.hidden = true;

    toggle.hidden = false;
    toggle.addEventListener("click", () => (row.hidden ? this.open() : this.close()));
  }

  open(): void {
    this.#row.hidden = false;
    this.#toggle.setAttribute("aria-pressed", "true");
    this.#drawVerse();
    this.#warmUp();
    void this.#lookOffline();
  }

  /** The reciter's timings fetched now, so that Play needn't wait for them. */
  #warmUp(): void {
    this.#timingsOf(this.#reciter).catch(() => {}); // Play asks again, and says so if it fails
  }

  /** The reader moved or a verse was selected: while nothing plays, the label shows where play would start. */
  readerChanged(): void {
    if (this.#row.hidden || !this.#audio.paused) return;
    const page = this.#quran.page(this.#reader.page);
    const onPage = (index: number) => index >= page[0].index && index <= page.at(-1)!.index;
    if (this.#verse !== null && !onPage(this.#verse)) this.#verse = null;
    if (this.#reader.selected !== null) this.#verse = null;
    this.#drawVerse();
  }

  close(): void {
    this.#request++;
    this.#audio.pause();
    this.#stopTicking();
    this.#row.hidden = true;
    this.#toggle.setAttribute("aria-pressed", "false");
    this.#reader.setPlaying(null);
  }

  #button(name: "play" | "close", label: Key, action: () => void): HTMLButtonElement {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "icon";
    b.innerHTML = icon(name);
    b.setAttribute("aria-label", t(label));
    b.title = t(label);
    b.addEventListener("click", action);
    return b;
  }

  #keep(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ reciter: this.#reciter.id, repeat: this.#repeat }));
    } catch {
      // storage blocked: for this visit
    }
  }

  #timingsOf(reciter: Reciter): Promise<Timings> {
    let timings = this.#timings.get(reciter.id);
    if (!timings) {
      timings = fetch(`/recitations/${reciter.id}.json`).then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.json() as Promise<Timings>;
      });
      this.#timings.set(reciter.id, timings);
      timings.catch(() => this.#timings.delete(reciter.id)); // asked again next time
    }
    return timings;
  }

  /** The first and last verse of the page a verse is on. */
  #pageRange(index: number): { first: number; last: number } {
    const { sura, aya } = this.#quran.ref(index);
    const verses = this.#quran.page(this.#quran.pageOf(sura, aya));
    return { first: verses[0].index, last: verses.at(-1)!.index };
  }

  #togglePlay(): void {
    // pressed again while loading: no longer wanted
    if (this.#loading) {
      this.#request++;
      this.#audio.pause();
      this.#stopTicking();
      this.#setLoading(false);
      return;
    }
    if (!this.#audio.paused) {
      this.#audio.pause();
      this.#stopTicking();
      return;
    }
    // from the selected verse, else where it stopped, else the page's first verse: each if it's on the page shown
    const page = this.#quran.page(this.#reader.page);
    const onPage = (index: number | null): index is number =>
      index !== null && index >= page[0].index && index <= page.at(-1)!.index;
    const selected = this.#reader.selected;
    const start = onPage(selected) ? selected : onPage(this.#verse) ? this.#verse : page[0].index;
    const resume =
      start === this.#verse && this.#audio.getAttribute("src") !== null && this.#audio.currentTime > 0;
    if (resume) {
      void this.#audio.play().then(() => this.#startTicking());
      return;
    }
    this.#range = this.#pageRange(start);
    void this.#playFrom(start, true);
  }

  /** Reads from a verse: its sura's file loaded if needed, the time set to the verse (its sura's start for 1). */
  async #playFrom(index: number, fromBasmala: boolean): Promise<void> {
    const request = ++this.#request;
    this.#error.hidden = true;
    this.#setLoading(true);
    let timings: Timings;
    try {
      timings = await this.#timingsOf(this.#reciter);
    } catch {
      if (request !== this.#request) return;
      this.#setLoading(false);
      this.#error.hidden = false;
      return;
    }
    if (request !== this.#request) return;
    const { sura, aya } = this.#quran.ref(index);
    if (this.#sura !== sura) {
      this.#audio.src = this.#kept(sura)
        ? `/recitations/audio/${this.#reciter.id}/${String(sura).padStart(3, "0")}.mp3`
        : audioUrl(this.#reciter, sura);
      this.#sura = sura;
    }
    // a sura's first verse from the file's start: with the basmala before it
    this.#audio.currentTime = aya === 1 && fromBasmala ? 0 : verseSpan(timings, sura, aya).start;
    this.#setVerse(index);
    try {
      await this.#audio.play();
      if (request === this.#request) this.#startTicking();
    } catch {
      // the browser refused to start (or the file can't load): shown by the error handler, or nothing to do
      if (request === this.#request) this.#setLoading(false);
    }
  }

  #setLoading(loading: boolean): void {
    this.#loading = loading;
    this.#drawPlaying();
  }

  #setVerse(index: number): void {
    this.#verse = index;
    this.#reader.setPlaying(index);
    this.#drawVerse();
  }

  #startTicking(): void {
    this.#stopTicking();
    this.#ticker = setInterval(() => void this.#tick(), 100);
  }

  #stopTicking(): void {
    clearInterval(this.#ticker);
    this.#ticker = undefined;
  }

  /** About ten times a second: the verse being read, its progress, and what follows when it ends. */
  async #tick(): Promise<void> {
    // a file that ended is paused too: that's when the next sura starts
    if (this.#verse === null || (this.#audio.paused && !this.#audio.ended)) return;
    const timings = await this.#timingsOf(this.#reciter);
    const { sura, aya } = this.#quran.ref(this.#verse);
    const now = this.#audio.currentTime;
    const span = verseSpan(timings, sura, aya);
    const bar = this.#progress.firstElementChild as HTMLElement;
    bar.style.inlineSize = `${Math.max(0, Math.min(1, (now - span.start) / (span.end - span.start))) * 100}%`;
    // read on, and the reader follows (no seek: no gap between verses)
    if (this.#repeat === "off") {
      const at = verseAt(timings, sura, now);
      if (at > aya && at <= this.#quran.data.suras[sura - 1].ayas) {
        this.#setVerse(this.#verse + (at - aya));
        return;
      }
    }
    const ended = this.#audio.ended || now >= span.end - 0.04;
    if (!ended) return;
    const next = nextVerse(this.#verse, this.#range, this.#repeat, this.#quran.verseCount);
    if (next === null) {
      this.#audio.pause();
      this.#stopTicking();
      return;
    }
    const nextRef = this.#quran.ref(next);
    // the next verse runs on in the same file: no seek, unless repeating
    if (next === this.#verse + 1 && nextRef.sura === sura && this.#repeat === "off") this.#setVerse(next);
    // into the next sura: from its file's start, with its basmala
    else void this.#playFrom(next, nextRef.sura !== sura && nextRef.aya === 1);
  }

  #drawPlaying(): void {
    const state = this.#loading ? "loading" : this.#audio.paused ? "play" : "pause";
    const label = state === "loading" ? "loadingRecitation" : state;
    this.#playButton.innerHTML = icon(state);
    this.#playButton.classList.toggle("loading", this.#loading);
    this.#playButton.setAttribute("aria-busy", String(this.#loading));
    this.#playButton.setAttribute("aria-label", t(label));
    this.#playButton.title = t(label);
  }

  #drawVerse(): void {
    const { sura, aya } = this.#quran.ref(this.#shown());
    this.#label.textContent = t("verseOf", {
      sura: suraName(this.#quran.data.suras[sura - 1]),
      aya: num(aya),
    });
    this.#drawSave();
  }

  /** The verse the label names: the one being read, else where play would start: the verse selected, if it's on
   *  the page shown (a selection stays when the page turns), else the page's first. */
  #shown(): number {
    if (this.#verse !== null) return this.#verse;
    const page = this.#quran.page(this.#reader.page);
    const selected = this.#reader.selected;
    const onPage = selected !== null && selected >= page[0].index && selected <= page.at(-1)!.index;
    return onPage ? selected : page[0].index;
  }

  /** Whether the reciter's file of a sura is kept on the device. */
  #kept(sura: number): boolean {
    return this.#offline?.saved[this.#reciter.id]?.includes(sura) ?? false;
  }

  /** Which suras are kept, looked at again every second while one is downloading. */
  async #lookOffline(): Promise<void> {
    clearTimeout(this.#watching);
    try {
      const response = await fetch("/recitations/saved");
      this.#offline = response.ok ? ((await response.json()) as OfflineState) : null;
    } catch {
      this.#offline = null;
    }
    this.#drawSave();
    const busy = this.#offline && (this.#offline.downloading || Object.keys(this.#offline.queued).length > 0);
    if (busy && !this.#row.hidden) this.#watching = setTimeout(() => void this.#lookOffline(), 1000);
  }

  /** The save button, for the label's sura: keep it, its download as it goes, or kept (press: remove it). */
  #drawSave(): void {
    const offline = this.#offline;
    this.#save.hidden = !offline;
    if (!offline) return;
    const sura = this.#quran.ref(this.#shown()).sura;
    const name = suraName(this.#quran.data.suras[sura - 1]);
    const id = this.#reciter.id;
    const now = offline.downloading?.reciter === id && offline.downloading.sura === sura ? offline.downloading : null;
    const waiting = offline.queued[id]?.includes(sura) ?? false;
    const failed = offline.failed?.reciter === id && offline.failed.sura === sura;
    const [state, label] = this.#kept(sura)
      ? (["saved", t("savedSura", { sura: name })] as const)
      : now || waiting
        ? ([
            "loading",
            t("savingSura", {
              sura: name,
              percent: now?.total ? `${num(Math.floor((now.done / now.total) * 100))}%` : "…",
            }),
          ] as const)
        : failed
          ? (["download", t("saveFailed", { sura: name })] as const)
          : (["download", t("saveSura", { sura: name })] as const);
    this.#save.innerHTML = icon(state);
    this.#save.classList.toggle("loading", state === "loading");
    this.#save.classList.toggle("kept", state === "saved");
    this.#save.setAttribute("aria-label", label);
    this.#save.title = label;
  }

  async #saveClicked(): Promise<void> {
    const sura = this.#quran.ref(this.#shown()).sura;
    const reciter = this.#reciter;
    let what: "save" | "remove" = "save";
    if (this.#kept(sura)) {
      const name = suraName(this.#quran.data.suras[sura - 1]);
      if (!confirm(t("removeSuraConfirm", { sura: name, reciter: isArabic() ? reciter.name.ar : reciter.name.en })))
        return;
      what = "remove";
      // its file goes: the CDN's from now on
      if (this.#sura === sura) this.#sura = 0;
    }
    await fetch(`/recitations/${what}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reciter: reciter.id, suras: [sura] }),
    }).catch(() => null);
    await this.#lookOffline();
  }
}
