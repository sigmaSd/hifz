// The knock on wood heard when a mistake is marked while reciting (app/ui/reciter.ts), as a teacher taps the desk:
// looking at the page isn't needed to know. Made here rather than kept as a file: a tone that falls and dies away
// in 0.16 s. Short and low on purpose, the microphone hears it too. Turned off in the settings (app/ui/settings.ts).

const KEY = "hifz-knock";
/** One knock for the mistakes told within this long, in ms: verses skipped are told in two or three times. */
const TOGETHER_MS = 2500;
const SECONDS = 0.16;
const LOUD = 0.45;

export class Knock {
  #context: AudioContext | null = null;
  #sound: AudioBuffer | null = null;
  #last = -Infinity;
  #on = saved();

  get on(): boolean {
    return this.#on;
  }
  set on(on: boolean) {
    this.#on = on;
    try {
      localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
      // storage blocked: this visit only
    }
  }

  /** Gets it ready to be heard at once: from a press, browsers want one before any sound. */
  ready(): void {
    if (!this.#on) return;
    if (!this.#context) {
      this.#context = new AudioContext();
      this.#sound = made(this.#context);
    }
    void this.#context.resume();
  }

  /** The recitation is over: the phone's sound is let go. */
  rest(): void {
    void this.#context?.close();
    this.#context = null;
  }

  play(): void {
    if (!this.#on || performance.now() - this.#last < TOGETHER_MS) return;
    this.#last = performance.now();
    this.ready();
    const knock = this.#context!.createBufferSource();
    knock.buffer = this.#sound;
    knock.connect(this.#context!.destination);
    knock.start();
  }
}

function saved(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

function made(context: AudioContext): AudioBuffer {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.round(rate * SECONDS), rate);
  const samples = buffer.getChannelData(0);
  let turn = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = i / rate;
    turn += (2 * Math.PI * (520 + 260 * Math.exp(-s / 0.012))) / rate;
    const edges = Math.min(1, s / 0.002) * Math.min(1, (SECONDS - s) / 0.02);
    samples[i] = LOUD * Math.sin(turn) * Math.exp(-s / 0.035) * edges;
  }
  return buffer;
}
