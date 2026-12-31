// Reciting heard on this device: the microphone's sound handed to Tilawa
// (./tilawa-worker.ts), and what it hears told as it comes: to the reciter (./reciter.ts) the word reached, and the
// words left out, changed or added; to the search (./picker.ts) the places it could be. Its model is part of the app (tools/fetch-tilawa.ts); where it isn't (a build
// without it), nothing listens. It only knows Hafs: in another riwaya its words are
// taken to that riwaya's own (src/words.ts).

import type { QuranData } from "../../src/quran.ts";
import type { Span } from "../../src/fitting.ts";
import type { Riwaya } from "../../src/riwayat.ts";
import type { Kind } from "../../src/marks.ts";
import { type Word, type WordMap, Words } from "../../src/words.ts";

export type { Kind, Word };

export type ToTilawa =
  | { load: true }
  /** From a verse, or from anywhere (null): to find the place. */
  | { take: number; start: { surah: number; ayah: number } | null }
  /** The same recitation, from a verse: a session's memory grows for as long as it lasts, so a long one is taken over
   *  by another now and then. */
  | { take: number; again: { surah: number; ayah: number } }
  | { take: number; samples: Float32Array; rate: number }
  | { take: number; end: true };
export type FromTilawa =
  | { ready: true }
  | { take: number; at: number; word: Word; from: Word }
  | { take: number; places: Span[]; sure: boolean }
  | { take: number; mistake: string; kind: Kind; word: Word; unsure: boolean }
  | { take: number; withdrawn: string }
  /** This much more sound is heard, in ms. */
  | { take: number; heard: number }
  | { take: number; ended: true }
  /** Of a recitation, or of the model (no take). */
  | { take?: number; error: string };

/** What both tell. */
interface Heard {
  /** How much sound waits to be heard, in ms: this device doesn't keep up when it grows. */
  behind(ms: number): void;
  failed(error: Error): void;
}

/** What a recitation from nowhere tells: the places it could be, best first; one once it's `sure`. */
export interface Finding extends Heard {
  places(spans: Span[], sure: boolean): void;
}

/** What a recitation tells as it goes. */
export interface Hearing extends Heard {
  /** The last word heard, the first of the run it's in (a jump starts another), and when (ms). */
  place(word: Word, from: Word, at: number): void;
  /** A mistake (`unsure`: something was heard there, too unclear to tell), and one taken back (told by `id`): both may
   *  come a little after the recitation is stopped. */
  mistake(id: string, kind: Kind, word: Word, unsure: boolean): void;
  withdrawn(id: string): void;
}

/** The sound is handed over in pieces of this long: what the model hears at once is 320 ms, not to wait beyond it. */
const PIECE_MS = 80;
/** What the model takes: asked of the browser, which makes it of the microphone's own rate for next to nothing.
 *  Tilawa does it in JavaScript, which took longer than all of the listening. */
const RATE = 16_000;
/** The model's memory is let go once the app has been out of sight this long: it takes a phone some seconds to load. */
const KEEP_MS = 5 * 60_000;
/** The page is drawn and settled first, before the model is loaded behind it. */
const SETTLE_MS = 1000;

/** The microphone as Tilawa wants it: the voice as it is, not made clearer for a call. */
export const VOICE: MediaTrackConstraints = {
  channelCount: 1,
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

/** The microphone's sound at the model's rate; at its own where the browser won't change it (Firefox). */
function open(stream: MediaStream): { context: AudioContext; source: MediaStreamAudioSourceNode } {
  const context = new AudioContext({ sampleRate: RATE });
  try {
    return { context, source: context.createMediaStreamSource(stream) };
  } catch {
    void context.close();
    const own = new AudioContext();
    return { context: own, source: own.createMediaStreamSource(stream) };
  }
}

export class TilawaListener {
  #worker: Worker | null = null;
  #ready: Promise<void> | null = null;
  #take = 0;
  /** The sound handed over and not heard yet, in ms: counted here, the worker sees none of it while it works. */
  #waiting = 0;
  #hearing: Hearing | null = null;
  #finding: Finding | null = null;
  #ended: (() => void) | null = null;
  #letGo: ReturnType<typeof setTimeout> | undefined;
  /** A microphone is being listened to. */
  #listening = false;
  /** The model is loaded before it's asked for; not again where that failed. */
  #ahead = false;

  /** What takes Tilawa's words to the riwaya's; null in Hafs, they're the same. */
  #words: Words | null;

  constructor(words: Words | null) {
    this.#words = words;
  }

  /** What hears the riwaya, its mushaf's text given; null where its model isn't here, or can't. */
  static async of(riwaya: Riwaya, text: QuranData): Promise<TilawaListener | null> {
    try {
      const model = await fetch("/tilawa/ort/ort-wasm-simd-threaded.wasm", { method: "HEAD" });
      if (!model.ok || model.headers.get("content-type") !== "application/wasm") return null;
      if (riwaya.id === "hafs") return new TilawaListener(null);
      const words = await fetch(`/tilawa/words/${riwaya.id}.json`);
      return words.ok ? new TilawaListener(new Words((await words.json()) as WordMap, text)) : null;
    } catch {
      return null;
    }
  }

  /** Whether the model is loaded: a recitation starts at once. */
  loaded = false;

  /** The model loaded behind the page, so that the microphone listens as soon as it's pressed; let go while the app
   *  is out of sight, and loaded again when it's back. */
  ahead(): void {
    this.#ahead = true;
    const seen = () => {
      if (document.hidden) return this.#rest();
      clearTimeout(this.#letGo);
      if (!this.#ahead) return;
      this.load().catch((error) => {
        console.error(error); // told when the microphone is pressed, if it fails again
        this.#ahead = false;
      });
    };
    document.addEventListener("visibilitychange", seen);
    setTimeout(() => requestIdleCallback(seen), SETTLE_MS);
  }

  /** The model loaded: once, until it's let go. */
  load(): Promise<void> {
    clearTimeout(this.#letGo);
    return (this.#ready ??= new Promise((resolve, reject) => {
      const worker = new Worker(new URL("./tilawa-worker.ts", import.meta.url), { type: "module" });
      this.#worker = worker;
      const fail = (error: Error) => {
        this.#drop();
        reject(error);
        (this.#hearing ?? this.#finding)?.failed(error);
      };
      worker.onerror = (event) => fail(new Error(event.message || "Tilawa stopped"));
      worker.onmessage = ({ data }: MessageEvent<FromTilawa>) => {
        if ("ready" in data) {
          this.loaded = true;
          resolve();
        } else if ("error" in data) {
          // one of a recitation before this one is nobody's any more
          if (data.take === undefined || data.take === this.#take) fail(new Error(data.error));
        } else this.#told(data);
      };
      this.#send({ load: true });
    }));
  }

  /** Listens to `stream` from the verse the reader starts at. Returns what stops it: what was heard last is told
   *  before it's over. */
  listen(
    stream: MediaStream,
    start: { surah: number; ayah: number },
    hearing: Hearing,
  ): Promise<() => Promise<void>> {
    this.#hearing = hearing;
    this.#finding = null;
    return this.#hear(stream, this.#words?.hafs(start.surah, start.ayah) ?? start);
  }

  /** The recitation goes on from a verse, in a pause: what was heard before is let go. */
  renew(start: { surah: number; ayah: number }): void {
    if (this.#hearing && this.#listening)
      this.#send({ take: this.#take, again: this.#words?.hafs(start.surah, start.ayah) ?? start });
  }

  /** Listens to `stream` to find where in the mushaf it is. Returns what stops it. */
  find(stream: MediaStream, finding: Finding): Promise<() => Promise<void>> {
    this.#hearing = null;
    this.#finding = finding;
    return this.#hear(stream, null);
  }

  async #hear(
    stream: MediaStream,
    start: { surah: number; ayah: number } | null,
  ): Promise<() => Promise<void>> {
    const take = ++this.#take;
    this.#waiting = 0;
    // the recitation before this one is no longer waited for
    this.#ended?.();
    this.#ended = null;
    const { context, source } = open(stream);
    try {
      await context.audioWorklet.addModule("/tap.js");
    } catch (error) {
      void context.close();
      throw error;
    }
    // another one began meanwhile: this one is over before it started
    if (take !== this.#take) {
      void context.close();
      return async () => {};
    }
    this.#send({ take, start });
    const tap = new AudioWorkletNode(context, "tap");
    const rate = context.sampleRate;
    let pieces: Float32Array[] = [];
    let length = 0;
    const hand = () => {
      const samples = new Float32Array(length);
      let at = 0;
      for (const piece of pieces) {
        samples.set(piece, at);
        at += piece.length;
      }
      pieces = [];
      length = 0;
      if (take === this.#take) this.#waiting += (samples.length / rate) * 1000;
      this.#send({ take, samples, rate }, [samples.buffer]);
    };
    tap.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      pieces.push(data);
      length += data.length;
      if (length >= (rate * PIECE_MS) / 1000) hand();
    };
    // a worklet runs only when it's heard: heard as silence
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(tap).connect(mute).connect(context.destination);
    let stopped = false;
    this.#listening = true;
    return async () => {
      if (stopped) return;
      stopped = true;
      if (take === this.#take) this.#listening = false;
      if (document.hidden) this.#rest();
      tap.port.onmessage = null;
      void context.close();
      if (take !== this.#take || !this.#worker) return;
      if (length) hand();
      await new Promise<void>((resolve) => {
        this.#ended = resolve;
        this.#send({ take, end: true });
      });
    };
  }

  /** Out of sight: its memory is let go after a while, unless the reader is reciting. */
  #rest(): void {
    clearTimeout(this.#letGo);
    this.#letGo = setTimeout(() => {
      if (document.hidden && !this.#listening) this.#drop();
    }, KEEP_MS);
  }

  #told(data: Exclude<FromTilawa, { ready: true } | { error: string }>): void {
    if (data.take !== this.#take) return; // of a recitation before this one
    if ("heard" in data) {
      this.#waiting = Math.max(0, this.#waiting - data.heard);
      (this.#hearing ?? this.#finding)?.behind(this.#waiting);
    } else if ("ended" in data) {
      this.#ended?.();
      this.#ended = null;
    } else if ("places" in data)
      this.#finding?.places(
        data.places.map(({ from, to }) => ({ from: this.#own(from), to: this.#own(to) })),
        data.sure,
      );
    else if ("mistake" in data) {
      const word = this.#words ? this.#words.mistake(data.kind, data.word) : data.word;
      if (word) this.#hearing?.mistake(data.mistake, data.kind, word, data.unsure);
    } else if ("withdrawn" in data) this.#hearing?.withdrawn(data.withdrawn);
    else this.#hearing?.place(this.#own(data.word), this.#own(data.from), data.at);
  }

  #own(word: Word): Word {
    return this.#words?.own(word) ?? word;
  }

  #drop(): void {
    this.#worker?.terminate();
    this.#worker = null;
    this.#ready = null;
    this.loaded = false;
    this.#ended?.();
    this.#ended = null;
  }

  #send(message: ToTilawa, transfer: Transferable[] = []): void {
    this.#worker?.postMessage(message, transfer);
  }
}
