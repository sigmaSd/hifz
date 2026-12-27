// Reciting aloud, the mushaf following: a row like the player's (app/ui/player.ts), opened with "Recite". The
// verse being recited is underlined and its page turned to (app/ui/along.ts); in a test (the first word shown, or
// nothing), each verse is shown once it's recited. The microphone's last seconds are written down by the speech
// model again and again (the companion's: this computer's, or the user's own over Tailscale), and src/follow.ts
// finds the place in what it wrote (./follow-worker.ts). It follows, and never judges: a mistake can't be told
// from a word the model wrote wrong.
//
// The recording is made in pieces that overlap, a new one every PIECE_MS, each a whole file from its start: what's
// sent is the older of the last two, so always the last 5 to 10 seconds.

import type { Followed } from "../../src/follow.ts";
import type { Quran } from "../../src/quran.ts";
import { Along } from "./along.ts";
import type { ToFollowWorker } from "./follow-worker.ts";
import { num, suraName, t } from "./i18n.ts";
import { icon } from "./icons.ts";
import type { Listen } from "./picker.ts";
import type { MushafReader } from "./reader.ts";
import { recordingType, showVoice } from "./voice.ts";

const PIECE_MS = 5000;
/** How often what's recited is written down, at most (the next waits for the last). */
const EVERY_MS = 1000;
/** Nothing is sent when no voice was heard for this long, and the microphone is let go after so much more. */
const QUIET_MS = 1500;
const GIVE_UP_MS = 3 * 60_000;
/** The level (app/ui/voice.ts) from which it's a voice, not a quiet room. */
const VOICE = 0.15;
/** How many times in a row writing down may fail (the network) before it stops. */
const FAILURES = 4;
/** The page is turned when this many words of its last verse are left: the reader needs the next one then. */
const WORDS_AHEAD = 3;
/** Verses passed over by at most so many were recited (not heard well), a longer way is a jump. */
const PASSED = 10;

interface Piece {
  recorder: MediaRecorder;
  chunks: Blob[];
  /** Told of the next chunk. */
  more: (() => void) | null;
}

/** A microphone recorded in pieces that overlap. */
class Pieces {
  #stream: MediaStream;
  #type = recordingType();
  #pieces: Piece[] = [];
  #timer: ReturnType<typeof setInterval>;

  constructor(stream: MediaStream) {
    this.#stream = stream;
    this.#add();
    this.#timer = setInterval(() => this.#add(), PIECE_MS);
  }

  #add(): void {
    const recorder = new MediaRecorder(this.#stream, {
      ...(this.#type ? { mimeType: this.#type } : {}),
      audioBitsPerSecond: 32_000,
    });
    const piece: Piece = { recorder, chunks: [], more: null };
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) piece.chunks.push(event.data);
      piece.more?.();
    });
    recorder.start();
    this.#pieces.push(piece);
    if (this.#pieces.length > 2) this.#pieces.shift()!.recorder.stop();
  }

  /** The last seconds, as a file. */
  async last(): Promise<Blob> {
    const piece = this.#pieces[0];
    await new Promise<void>((resolve) => {
      piece.more = resolve;
      piece.recorder.requestData();
    });
    piece.more = null;
    return new Blob(piece.chunks, { type: piece.recorder.mimeType });
  }

  stop(): void {
    clearInterval(this.#timer);
    for (const { recorder } of this.#pieces) if (recorder.state !== "inactive") recorder.stop();
  }
}

export class Reciter {
  #quran: Quran;
  #reader: MushafReader;
  #row: HTMLElement;
  #toggle: HTMLButtonElement;
  #listen: Listen;
  /** Told when it opens: the player makes way. */
  #opened: () => void;
  #button: HTMLButtonElement;
  #label: HTMLButtonElement;
  #voice: HTMLElement;
  #status: HTMLElement;
  #along: Along;
  #worker: Worker | null = null;
  /** The recitation under way: what ends it. */
  #session: { stop: () => void; stopped: boolean } | null = null;
  /** The verse last heard, and those recited: shown in a test. */
  #last: number | null = null;
  #recited = new Set<number>();

  constructor(
    quran: Quran,
    reader: MushafReader,
    row: HTMLElement,
    toggle: HTMLButtonElement,
    listen: Listen,
    opened: () => void,
  ) {
    this.#quran = quran;
    this.#reader = reader;
    this.#row = row;
    this.#toggle = toggle;
    this.#listen = listen;
    this.#opened = opened;
    this.#button = document.createElement("button");
    this.#button.type = "button";
    this.#button.className = "icon play";
    this.#button.addEventListener("click", () => (this.#session ? this.#stop() : void this.#start()));
    this.#label = document.createElement("button");
    this.#label.type = "button";
    this.#label.className = "player-verse";
    this.#along = new Along(
      reader,
      this.#label,
      () => this.#session !== null,
      () => this.#draw(),
    );
    this.#voice = document.createElement("div");
    this.#voice.className = "picker-voice reciter-voice";
    this.#voice.setAttribute("aria-hidden", "true");
    this.#voice.hidden = true;
    this.#status = document.createElement("span");
    this.#status.className = "player-hint";
    this.#status.setAttribute("role", "status");
    const close = document.createElement("button");
    close.type = "button";
    close.className = "icon";
    close.innerHTML = icon("close");
    close.title = t("reciteClose");
    close.setAttribute("aria-label", close.title);
    close.addEventListener("click", () => this.close());
    row.replaceChildren(this.#button, this.#label, this.#voice, this.#status, close);
    toggle.addEventListener("click", () => (row.hidden ? this.open() : this.close()));
    // offered where there's a speech model, or a computer to ask for one
    void listen.available().then(
      (there) => (toggle.hidden = !there),
      () => {},
    );
  }

  open(): void {
    this.#opened();
    this.#row.hidden = false;
    this.#toggle.setAttribute("aria-pressed", "true");
    void this.#start();
  }

  close(): void {
    if (this.#row.hidden) return;
    this.#stop();
    this.#row.hidden = true;
    this.#toggle.setAttribute("aria-pressed", "false");
    this.#along.verse = null;
    this.#along.away = false;
    this.#last = null;
    this.#recited.clear();
    this.#reader.setPlaying(null);
  }

  /** The reader moved, or a verse was selected. */
  readerChanged(): void {
    if (this.#row.hidden) return;
    this.#along.moved();
    // back on a page: what was recited of it shows again
    this.#reader.reveal(this.#recited);
    if (!this.#session) this.#draw();
  }

  /** The verse it starts from: the one selected, the one it stopped at, else the first: each if it's on the page. */
  #from(): number {
    const here = this.#quran.page(this.#reader.page);
    const onPage = (index: number | null): index is number =>
      index !== null && index >= here[0].index && index <= here.at(-1)!.index;
    if (onPage(this.#reader.selected)) return this.#reader.selected;
    return onPage(this.#along.verse) ? this.#along.verse : here[0].index;
  }

  #draw(): void {
    const on = this.#session !== null;
    this.#button.innerHTML = icon(on ? "pause" : "mic");
    this.#button.title = t(on ? "stopReciting" : "reciteAloud");
    this.#button.setAttribute("aria-label", this.#button.title);
    const { sura, aya } = this.#quran.ref(
      on || this.#along.away ? (this.#along.verse ?? this.#from()) : this.#from(),
    );
    this.#along.draw(t("verseOf", { sura: suraName(this.#quran.data.suras[sura - 1]), aya: num(aya) }));
  }

  #say(text: string, failed = false): void {
    this.#status.textContent = text;
    this.#status.hidden = !text;
    this.#status.classList.toggle("player-error", failed);
  }

  #stop(): void {
    this.#session?.stop();
    this.#say("");
    this.#draw();
  }

  async #start(): Promise<void> {
    if (this.#session) return;
    const session = { stop: () => {}, stopped: false };
    this.#session = session;
    session.stop = () => {
      session.stopped = true;
      this.#session = null;
    };
    const from = this.#from();
    // the line under the verse shows the place from here on: one selected has done its work
    if (this.#reader.selected !== null) this.#reader.select(null);
    this.#along.begin();
    this.#along.go(from);
    this.#last = null;
    this.#say("");
    this.#draw();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      if (session.stopped) return;
      this.#stop();
      this.#say(t("reciteFailed", { error: (error as Error).message }), true);
      return;
    }
    if (session.stopped) return stream.getTracks().forEach((track) => track.stop());
    let spoke = 0; // nothing yet
    const started = Date.now();
    const quiet = showVoice(stream, this.#voice, (level) => {
      if (level > VOICE) spoke = Date.now();
    });
    const pieces = new Pieces(stream);
    // the screen stays on: there's nothing to touch while reciting
    const lock = navigator.wakeLock?.request("screen").catch(() => null);
    session.stop = () => {
      session.stopped = true;
      this.#session = null;
      quiet();
      pieces.stop();
      for (const track of stream.getTracks()) track.stop();
      void lock?.then((held) => held?.release());
    };
    this.#send({ start: from });
    let failures = 0;
    while (!session.stopped) {
      const turn = Date.now();
      if (turn - spoke < QUIET_MS) {
        try {
          const text = await this.#listen.transcribe(await pieces.last());
          if (session.stopped) return;
          const place = await this.#place(text);
          if (session.stopped) return;
          failures = 0;
          if (place.sure) this.#came(place);
        } catch (error) {
          if (session.stopped) return;
          failures++;
          // now and then the model fails on a bit of sound: the next one goes through
          if (failures >= FAILURES) {
            this.#stop();
            this.#say(t("reciteFailed", { error: (error as Error).message }), true);
            return;
          }
        }
      } else if (turn - Math.max(spoke, started) > GIVE_UP_MS) {
        this.#stop();
        this.#say(t("reciteQuiet"));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.max(100, EVERY_MS - (Date.now() - turn))));
    }
  }

  /** The reciter is at `place`. */
  #came({ verse, left, words }: Followed): void {
    this.#say("");
    const last = this.#last;
    this.#last = verse;
    const again: number[] = [];
    if (last !== null && verse < last) {
      // taken again from before: hidden again, to be recited from memory
      for (const i of this.#recited) if (i >= verse) again.push(i);
      for (const i of again) this.#recited.delete(i);
    } else if (last !== null && verse - last <= PASSED)
      for (let i = last; i < verse; i++) this.#recited.add(i);
    if (left <= 0) this.#recited.add(verse);
    // reading from the page, its last words are read ahead of the voice: the next page is needed by then
    const { sura, aya } = this.#quran.ref(verse);
    const ends = this.#quran.page(this.#quran.pageOf(sura, aya)).at(-1)!.index === verse;
    const turn =
      this.#reader.mode === "show" &&
      ends &&
      verse + 1 < this.#quran.verseCount &&
      left <= Math.min(WORDS_AHEAD, Math.floor(words / 2));
    if (turn) this.#along.go(verse + 1);
    else this.#along.go(verse, Math.min(1, Math.max(0, (words - left) / words)));
    this.#reader.reveal(this.#recited, again);
    this.#draw();
  }

  #send(message: ToFollowWorker): void {
    if (!this.#worker) {
      this.#worker = new Worker(new URL("./follow-worker.ts", import.meta.url), { type: "module" });
      this.#worker.postMessage({ mushaf: this.#quran.data } satisfies ToFollowWorker);
    }
    this.#worker.postMessage(message);
  }

  /** Where `text`, just heard, is (one question at a time). */
  #place(text: string): Promise<Followed> {
    const here = this.#quran.page(this.#reader.page);
    if (!this.#worker) this.#send({ start: this.#along.verse ?? here[0].index }); // the last one failed
    // anywhere on the page shown, when it isn't the place's, and before the first verse is heard
    const look = this.#along.away || this.#last === null;
    this.#send({ heard: text, shown: look ? [here[0].index, here.at(-1)!.index] : null });
    const worker = this.#worker!;
    return new Promise((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Followed>) => resolve(data);
      worker.onerror = (event) => {
        this.#worker = null; // a new one next time
        worker.terminate();
        reject(new Error(event.message || "the search stopped"));
      };
    });
  }
}
