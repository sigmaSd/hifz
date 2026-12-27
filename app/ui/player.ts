// The recitation player: a slim row under the bar, opened with "Listen". It reads from the selected verse (or
// the page's first) verse after verse, the verse being read underlined in the mushaf and the page turned
// as it goes; repeat reads one verse again and again, each verse three times, or the page or the sura from its
// start. The audio is one file per sura on mp3quran's CDN; a verse is played by seeking to its timing
// (src/recitation.ts), checked about ten times a second. The reciters are those of the mushaf's riwaya (src/riwayat.ts), whose numbering their
// timings follow; the one chosen (for each riwaya) and the repeat are kept in the browser. A sura can be kept
// on the device, to
// listen offline (src/server/offline.ts): its file is played from there then.

import type { Quran } from "../../src/quran.ts";
import type { OfflineState } from "../../src/server/offline.ts";
import { FIRST, storageKey } from "../../src/riwayat.ts";
import {
  audioUrl,
  nextVerse,
  verseAt,
  verseSpan,
  type Reciter,
  type Repeat,
  type Timings,
} from "../../src/recitation.ts";
import { isArabic, num, suraName, t, type Key } from "./i18n.ts";
import { icon } from "./icons.ts";
import type { MushafReader } from "./reader.ts";

const REPEATS: [Repeat, Key][] = [
  ["off", "repeatOff"],
  ["verse", "repeatVerse"],
  ["verse3", "repeatVerse3"],
  ["page", "repeatPage"],
  ["sura", "repeatSura"],
];
/** How long after it stops the recitation is said to be over (`reciting`): between two suras, while the next
 *  one's file loads, it isn't. */
const OVER_MS = 15_000;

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
  /** The riwaya's reciters, and where the one chosen is kept. */
  #reciters: Reciter[];
  #key: string;
  #reciter: Reciter;
  #repeat: Repeat = "off";
  #timings = new Map<string, Promise<Timings>>();
  /** The verse being read (index in the mushaf), how many times it was, and what's read again from its start:
   *  the page or the sura it's in. */
  #verse: number | null = null;
  #read = 0;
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
  /** What to keep on the device (the save button's menu). */
  readonly saveMenu: HTMLElement;
  #watching: ReturnType<typeof setTimeout> | undefined;
  /** Told when a recitation starts, and when it's over (the Android app keeps running meanwhile). */
  #reciting: (on: boolean) => void;
  #isReciting = false;
  #over: ReturnType<typeof setTimeout> | undefined;

  constructor(
    quran: Quran,
    reader: MushafReader,
    row: HTMLElement,
    toggle: HTMLButtonElement,
    reciting: (on: boolean) => void = () => {},
  ) {
    this.#reciting = reciting;
    this.#quran = quran;
    this.#reader = reader;
    this.#row = row;
    this.#toggle = toggle;
    this.#reciters = reader.riwaya.reciters;
    this.#reciter = this.#reciters[0];
    this.#key = storageKey("hifz.player", reader.riwaya);
    try {
      const kept = JSON.parse(localStorage.getItem(this.#key) ?? "{}") as {
        reciter?: string;
        repeat?: Repeat;
      };
      this.#reciter = this.#reciters.find((r) => r.id === kept.reciter) ?? this.#reciters[0];
      if (REPEATS.some(([r]) => r === kept.repeat)) this.#repeat = kept.repeat!;
    } catch {
      // nothing kept, or storage blocked
    }
    this.#audio.preload = "auto";
    this.#audio.addEventListener("play", () => {
      this.#drawPlaying();
      this.#say(true);
    });
    this.#audio.addEventListener("playing", () => this.#setLoading(false));
    // the ticker slows to once a second when the page isn't shown (a phone with its screen off); these don't
    for (const event of ["timeupdate", "ended"]) this.#audio.addEventListener(event, () => void this.#tick());
    this.#audio.addEventListener("waiting", () => this.#setLoading(!this.#audio.paused)); // buffering
    this.#audio.addEventListener("pause", () => {
      this.#setLoading(false);
      this.#say(false);
    });
    this.#audio.addEventListener("error", () => {
      if (!this.#audio.getAttribute("src")) return;
      this.#setLoading(false);
      this.#error.hidden = false;
      this.#stopTicking();
      this.#drawPlaying();
    });

    // the row: play between the verse before and the one after, the verse, its progress, the reciter, the
    // repeat, close
    this.#playButton = this.#button("play", "play", () => this.#togglePlay());
    this.#playButton.classList.add("play");
    const buttons = document.createElement("span");
    buttons.className = "player-buttons";
    buttons.append(
      this.#button("previous", "previousVerse", () => this.#step(-1)),
      this.#playButton,
      this.#button("next", "nextVerse", () => this.#step(1)),
    );
    this.#mediaKeys();
    this.#label = document.createElement("span");
    this.#label.className = "player-verse";
    this.#progress = document.createElement("span");
    this.#progress.className = "player-progress";
    this.#progress.append(document.createElement("span"));
    const reciter = document.createElement("select");
    reciter.className = "player-reciter";
    reciter.setAttribute("aria-label", t("reciter"));
    reciter.title = t("reciter");
    for (const r of this.#reciters) reciter.add(new Option(isArabic() ? r.name.ar : r.name.en, r.id));
    reciter.value = this.#reciter.id;
    reciter.addEventListener("change", () => {
      this.#reciter = this.#reciters.find((r) => r.id === reciter.value) ?? this.#reciters[0];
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
    this.#save.setAttribute("aria-haspopup", "menu");
    this.#save.addEventListener("click", () =>
      this.saveMenu.hidden ? this.#openSaveMenu() : this.closeSaveMenu(),
    );
    this.saveMenu = document.createElement("div");
    this.saveMenu.className = "menu save-menu";
    this.saveMenu.setAttribute("role", "menu");
    this.saveMenu.hidden = true;
    document.body.append(this.saveMenu);
    document.addEventListener("pointerdown", (event) => {
      const path = event.composedPath();
      if (!this.saveMenu.hidden && !path.includes(this.saveMenu) && !path.includes(this.#save))
        this.closeSaveMenu();
    });
    const repeat = document.createElement("select");
    repeat.className = "player-repeat";
    repeat.setAttribute("aria-label", t("repeat"));
    repeat.title = t("repeat");
    for (const [mode, label] of REPEATS) repeat.add(new Option(t(label), mode));
    repeat.value = this.#repeat;
    repeat.addEventListener("change", () => {
      this.#repeat = repeat.value as Repeat;
      this.#read = 0;
      this.#keep();
      // the page or the sura of the verse being read, from here on
      if (this.#verse !== null) this.#range = this.#rangeOf(this.#verse);
    });
    this.#error = document.createElement("span");
    this.#error.className = "player-error";
    this.#error.textContent = t("audioFailed");
    this.#error.hidden = true;
    const close = this.#button("close", "closePlayer", () => this.close());
    row.replaceChildren(
      buttons,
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
    this.closeSaveMenu();
    this.#request++;
    this.#audio.pause();
    this.#stopTicking();
    this.#row.hidden = true;
    this.#toggle.setAttribute("aria-pressed", "false");
    this.#reader.setPlaying(null);
  }

  #button(name: "play" | "previous" | "next" | "close", label: Key, action: () => void): HTMLButtonElement {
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
      localStorage.setItem(this.#key, JSON.stringify({ reciter: this.#reciter.id, repeat: this.#repeat }));
    } catch {
      // storage blocked: for this visit
    }
  }

  #timingsOf(reciter: Reciter): Promise<Timings> {
    let timings = this.#timings.get(reciter.id);
    if (!timings) {
      timings = fetch(`/recitations/${reciter.id}.json`)
        .then((r) => {
          if (!r.ok) throw new Error(`${r.status}`);
          return r.json() as Promise<Timings>;
        })
        .then((found) => {
          // timed in this riwaya's numbering (a file from before Hifz had riwayat says none: the first's)
          if ((found.riwaya ?? FIRST.id) !== reciter.riwaya)
            throw new Error(`${reciter.id}: another riwaya's timings`);
          return found;
        });
      this.#timings.set(reciter.id, timings);
      timings.catch(() => this.#timings.delete(reciter.id)); // asked again next time
    }
    return timings;
  }

  /** What's read again from its start, when a verse is read: the first and last verse of its sura (repeat
   *  sura), else of its page. */
  #rangeOf(index: number): { first: number; last: number } {
    const { sura, aya } = this.#quran.ref(index);
    if (this.#repeat === "sura") {
      const first = this.#quran.index(sura, 1);
      return { first, last: first + this.#quran.data.suras[sura - 1].ayas - 1 };
    }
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
    this.#read = 0;
    this.#range = this.#rangeOf(start);
    void this.#playFrom(start, true);
  }

  /** The verse before (-1) or after (1) the one the label names, read from its start. */
  #step(by: 1 | -1): void {
    const index = this.#shown() + by;
    if (index < 0 || index >= this.#quran.verseCount) return;
    this.#read = 0;
    this.#range = this.#rangeOf(index);
    void this.#playFrom(index, true);
  }

  /** The keyboard's and headphones' play, previous and next keys, where the system passes them on. */
  #mediaKeys(): void {
    if (!("mediaSession" in navigator)) return;
    const keys: [MediaSessionAction, () => void][] = [
      ["play", () => this.#audio.paused && this.#togglePlay()],
      ["pause", () => !this.#audio.paused && this.#togglePlay()],
      ["previoustrack", () => this.#step(-1)],
      ["nexttrack", () => this.#step(1)],
    ];
    for (const [key, act] of keys)
      try {
        navigator.mediaSession.setActionHandler(key, act);
      } catch {
        // a key this browser doesn't know
      }
  }

  /** Says the recitation started, or that it's over once it has stopped for OVER_MS. */
  #say(on: boolean): void {
    clearTimeout(this.#over);
    if (!on)
      this.#over = setTimeout(() => {
        this.#isReciting = false;
        this.#reciting(false);
      }, OVER_MS);
    else if (!this.#isReciting) {
      this.#isReciting = true;
      this.#reciting(true);
    }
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
    if (index !== this.#verse) this.#read = 0;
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
    // read on, and the reader follows (no seek: no gap between verses), up to the end of what's repeated
    if (this.#repeat !== "verse" && this.#repeat !== "verse3") {
      const at = verseAt(timings, sura, now);
      const index = this.#verse + (at - aya);
      const within = this.#repeat === "off" || index <= this.#range.last;
      if (at > aya && at <= this.#quran.data.suras[sura - 1].ayas && within) {
        this.#setVerse(index);
        return;
      }
    }
    const ended = this.#audio.ended || now >= span.end - 0.04;
    if (!ended) return;
    this.#read++;
    const next = nextVerse(this.#verse, this.#range, this.#repeat, this.#quran.verseCount, this.#read);
    if (next === null) {
      this.#audio.pause();
      this.#stopTicking();
      return;
    }
    const nextRef = this.#quran.ref(next);
    // the next verse runs on in the same file: no seek
    if (next === this.#verse + 1 && nextRef.sura === sura) this.#setVerse(next);
    // back to a verse; or to a sura's start (the next one's, or the one repeated): with its basmala
    else void this.#playFrom(next, next !== this.#verse);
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
    const name = t("verseOf", { sura: suraName(this.#quran.data.suras[sura - 1]), aya: num(aya) });
    this.#label.textContent = name;
    if ("mediaSession" in navigator && this.#verse !== null)
      navigator.mediaSession.metadata = new MediaMetadata({
        title: name,
        artist: isArabic() ? this.#reciter.name.ar : this.#reciter.name.en,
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
    const now =
      offline.downloading?.reciter === id && offline.downloading.sura === sura ? offline.downloading : null;
    const waiting = offline.queued[id]?.includes(sura) ?? false;
    const others = this.#coming(id).length;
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
          : others > 0
            ? (["loading", t("savingSuras", { count: num(others) })] as const)
            : (["download", t("saveSura", { sura: name })] as const);
    this.#save.innerHTML = icon(state);
    this.#save.classList.toggle("loading", state === "loading");
    this.#save.classList.toggle("kept", state === "saved");
    this.#save.setAttribute("aria-label", label);
    this.#save.title = label;
  }

  /** The suras of `reciter` downloading or waiting to. */
  #coming(reciter: string): number[] {
    const offline = this.#offline;
    if (!offline) return [];
    const now = offline.downloading?.reciter === reciter ? [offline.downloading.sura] : [];
    return [...now, ...(offline.queued[reciter] ?? [])];
  }

  /** The suras with a verse in juz' `juz` (1–30): from the one it starts in to the one it ends in. */
  #juzSuras(juz: number): number[] {
    const starts = this.#quran.data.juz;
    const [sura] = starts[juz - 1]!;
    const next = starts[juz];
    const last = next ? (next[1] === 1 ? next[0] - 1 : next[0]) : 114;
    return Array.from({ length: last - sura + 1 }, (_, k) => sura + k);
  }

  /** The menu over the save button: this sura (kept or removed), its juz', the whole Quran; all removed. */
  #openSaveMenu(): void {
    const offline = this.#offline;
    if (!offline) return;
    const reciter = this.#reciter;
    const reciterName = isArabic() ? reciter.name.ar : reciter.name.en;
    const kept = new Set(offline.saved[reciter.id] ?? []);
    const coming = new Set(this.#coming(reciter.id));
    const shown = this.#quran.ref(this.#shown());
    const sura = shown.sura;
    const name = suraName(this.#quran.data.suras[sura - 1]);
    const juz = this.#quran.juzOf(this.#reader.page);
    const missing = (suras: number[]) => suras.filter((n) => !kept.has(n) && !coming.has(n));
    const item = (label: string, act: () => void | Promise<void>) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.textContent = label;
      b.addEventListener("click", () => {
        this.closeSaveMenu();
        void act();
      });
      return b;
    };
    const items: HTMLElement[] = [];
    const hint = document.createElement("p");
    hint.className = "menu-hint";
    hint.textContent = t("keptCount", { count: num(kept.size), reciter: reciterName });
    if (coming.size > 0) hint.textContent += ` · ${t("savingSuras", { count: num(coming.size) })}`;
    items.push(hint);
    if (kept.has(sura))
      items.push(item(t("removeSura", { sura: name }), () => this.#removeSuras([sura], name)));
    else if (!coming.has(sura))
      items.push(item(t("keepSura", { sura: name }), () => this.#saveSuras([sura])));
    const juzLeft = missing(this.#juzSuras(juz));
    if (juzLeft.length > 0) items.push(item(t("keepJuz", { juz: num(juz) }), () => this.#saveSuras(juzLeft)));
    const allLeft = missing(Array.from({ length: 114 }, (_, k) => k + 1));
    if (allLeft.length > 0)
      items.push(
        item(t("keepAll"), () => {
          if (confirm(t("keepAllConfirm", { reciter: reciterName }))) return this.#saveSuras(allLeft);
        }),
      );
    if (kept.size > 0) {
      items.push(document.createElement("hr"));
      items.push(
        item(t("removeAll", { reciter: reciterName }), () => {
          if (confirm(t("removeAllConfirm", { reciter: reciterName }))) return this.#removeSuras([...kept]);
        }),
      );
    }
    this.saveMenu.replaceChildren(...items);
    // above the button, its end at the button's end
    const box = this.#save.getBoundingClientRect();
    this.saveMenu.style.insetBlockStart = "auto";
    this.saveMenu.style.bottom = `${window.innerHeight - box.top + 6}px`;
    this.saveMenu.style.insetInlineEnd = "auto";
    this.saveMenu.style.left = `${Math.max(10, Math.min(box.left, window.innerWidth - 10 - 288))}px`;
    this.saveMenu.hidden = false;
    this.#save.setAttribute("aria-expanded", "true");
    this.saveMenu.querySelector<HTMLElement>("button")?.focus();
  }

  closeSaveMenu(): void {
    this.saveMenu.hidden = true;
    this.#save.setAttribute("aria-expanded", "false");
  }

  async #saveSuras(suras: number[]): Promise<void> {
    await this.#post("save", suras);
  }

  /** Removed after asking, when it's one sura (`name`); its file goes: the CDN's from now on. */
  async #removeSuras(suras: number[], name?: string): Promise<void> {
    const reciter = this.#reciter;
    if (
      name &&
      !confirm(
        t("removeSuraConfirm", { sura: name, reciter: isArabic() ? reciter.name.ar : reciter.name.en }),
      )
    )
      return;
    if (suras.includes(this.#sura)) this.#sura = 0;
    await this.#post("remove", suras);
  }

  async #post(what: "save" | "remove", suras: number[]): Promise<void> {
    await fetch(`/recitations/${what}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reciter: this.#reciter.id, suras }),
    }).catch(() => null);
    await this.#lookOffline();
  }
}
