// Reciting aloud, the mushaf following: a row like the player's (app/ui/player.ts), opened with "Recite". The
// verse being recited is underlined and its page turned to (app/ui/along.ts); in a test (the first word shown, or
// nothing), each verse is shown once it's recited, or passed over: one left out is shown too, marked. This
// device listens by itself (app/ui/tilawa.ts), and the recitation is never sent anywhere: where it can't, there's no
// reciting. Tilawa hears each word, and tells those left out, changed or added: they're marked on the page and
// counted in the row, until recited again, right this time (src/marks.ts). Those it isn't sure of are marked more
// lightly, as words to check, with no knock (off in the settings: app/ui/settings.ts).

import type { Quran } from "../../src/quran.ts";
import { type Attempt, Marks, type Mistake } from "../../src/marks.ts";
import { wordsIn } from "../../src/trail.ts";
import type { Knock } from "./knock.ts";
import { Along } from "./along.ts";
import { num, suraName, t } from "./i18n.ts";
import { icon } from "./icons.ts";
import type { Marked, MushafReader } from "./reader.ts";
import type { Switch } from "./switch.ts";
import { type Hearing, type TilawaListener, VOICE as AS_IT_IS, type Word } from "./tilawa.ts";
import { Pause } from "../../src/pause.ts";
import { showVoice } from "./voice.ts";

/** The microphone is let go when no voice was heard for this long. */
const GIVE_UP_MS = 3 * 60_000;
/** The level (app/ui/voice.ts) from which it's a voice, not a quiet room. */
const VOICE = 0.15;
/** Its last word said, the page is turned once the voice pauses (src/pause.ts); at the latest after this long, in ms,
 *  where a noise goes on. */
const TURN_MS = 6000;
/** A recitation this long is taken over by a fresh session of Tilawa's, at the end of a verse, once the voice pauses:
 *  what a session keeps grows by 2 MB a minute. Not oftener: the new one takes a second or two to be sure of the
 *  place, and may miss a mistake in the first words. */
const RENEW_MS = 20 * 60_000;
/** This device is behind the voice by this much, in ms: said, then given up. */
const BEHIND_MS = 4000;
const TOO_FAR_MS = 30_000;

/** Verses passed over by at most so many are shown: recited and not heard well, or left out, and marked. A longer way
 *  is a jump. */
const PASSED = 10;

/** A recitation under way. */
interface Session {
  stop: () => void;
  stopped: boolean;
}

export class Reciter {
  #quran: Quran;
  #reader: MushafReader;
  #row: HTMLElement;
  #toggle: HTMLButtonElement;
  /** Told when it opens: the player makes way. */
  #opened: () => void;
  #button: HTMLButtonElement;
  #label: HTMLButtonElement;
  #voice: HTMLElement;
  #status: HTMLElement;
  #along: Along;
  /** The recitation under way: what ends it. */
  #session: Session | null = null;
  /** Listening on this device, where it can. */
  #tilawa: TilawaListener | null = null;
  /** Heard when a mistake is marked. */
  #knock: Knock;
  /** Whether the words Tilawa isn't sure of are marked too. */
  #doubts: Switch;
  /** What was recited wrong; the row's count, and the one it showed last. */
  #marks: Marks;
  #count: HTMLButtonElement;
  #shown = -1;
  /** What it said of a word to check. */
  #check = "";
  #drawn = "";
  /** The mistakes heard already, with a knock. */
  #told = new Set<string>();
  /** The verse last heard, and those recited: shown in a test. */
  #last: number | null = null;
  #recited = new Set<number>();
  /** The last word of a page said, of `verse`, at `since` (0: the page is turned): the next page comes when the voice
   *  pauses, with the rest of the verse (`rest`: how much of it was said) or the next one. */
  #turning: { verse: number; page: number; since: number; rest: number | null } | null = null;
  /** A verse was just said to its end: a pause now is one between two verses. */
  #ended: number | null = null;

  constructor(
    quran: Quran,
    reader: MushafReader,
    row: HTMLElement,
    toggle: HTMLButtonElement,
    tilawa: Promise<TilawaListener | null>,
    knock: Knock,
    doubts: Switch,
    opened: () => void,
  ) {
    this.#quran = quran;
    this.#marks = new Marks(
      (verse) => this.#words(verse).length,
      (verse) => quran.ref(verse).sura,
    );
    this.#reader = reader;
    this.#row = row;
    this.#toggle = toggle;
    this.#knock = knock;
    this.#doubts = doubts;
    doubts.changed = () => {
      this.#shown = -1;
      if (this.#check && this.#status.textContent === this.#check) this.#say("");
      this.#marked();
    };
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
    this.#count = document.createElement("button");
    this.#count.type = "button";
    this.#count.className = "reciter-mistakes";
    this.#count.title = t("reciteMistakesTitle");
    this.#count.hidden = true;
    this.#count.addEventListener("click", () => this.#next());
    const close = document.createElement("button");
    close.type = "button";
    close.className = "icon";
    close.innerHTML = icon("close");
    close.title = t("reciteClose");
    close.setAttribute("aria-label", close.title);
    close.addEventListener("click", () => this.close());
    row.replaceChildren(this.#button, this.#label, this.#voice, this.#count, this.#status, close);
    toggle.addEventListener("click", () => (row.hidden ? this.open() : this.close()));
    // offered where this device can listen
    void tilawa.then((here) => {
      this.#tilawa = here;
      toggle.hidden = !here;
    });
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
    this.#marks.clear();
    this.#marked();
    this.#reader.setPlaying(null);
  }

  /** The microphone is needed elsewhere (the search): it stops listening, its place kept. */
  pause(): void {
    if (this.#session) this.#stop();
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
    const here = this.#quran.shownOn(this.#reader.page);
    const onPage = (index: number | null): index is number => index !== null && here.includes(index);
    if (onPage(this.#reader.selected)) return this.#reader.selected;
    return onPage(this.#along.verse) ? this.#along.verse : this.#quran.page(this.#reader.page)[0].index;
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
    this.#turning = null;
    this.#ended = null;
    this.#knock.rest();
    this.#say("");
    this.#draw();
  }

  async #start(): Promise<void> {
    const here = this.#tilawa;
    if (this.#session || !here) return;
    const session: Session = { stop: () => {}, stopped: false };
    this.#session = session;
    session.stop = () => {
      session.stopped = true;
      this.#session = null;
    };
    this.#knock.ready(); // at the press, before anything is waited for
    const from = this.#from();
    // the line under the verse shows the place from here on: one selected has done its work
    if (this.#reader.selected !== null) this.#reader.select(null);
    this.#along.begin();
    this.#along.go(from);
    this.#last = null;
    this.#say("");
    this.#draw();
    if (!here.loaded) this.#say(t("reciteLoading"));
    let stream: MediaStream;
    try {
      await here.load();
      if (session.stopped) return;
      this.#say("");
      stream = await navigator.mediaDevices.getUserMedia({ audio: AS_IT_IS });
    } catch (error) {
      if (session.stopped) return;
      this.#stop();
      this.#say(t("reciteFailed", { error: (error as Error).message }), true);
      return;
    }
    if (session.stopped) return stream.getTracks().forEach((track) => track.stop());
    let spoke = 0; // nothing yet
    const started = Date.now();
    const pause = new Pause();
    let renewed = started;
    const quiet = showVoice(stream, this.#voice, (level) => {
      if (level > VOICE) spoke = Date.now();
      pause.moment(level);
      this.#pages(pause.now);
      // between two verses, nothing is being said that a new session would miss
      if (this.#ended !== null && pause.now && Date.now() - renewed > RENEW_MS) {
        renewed = Date.now();
        const next = Math.min(this.#ended + 1, this.#quran.verseCount - 1);
        const { sura, aya } = this.#quran.ref(next);
        here.renew({ surah: sura, ayah: aya });
      }
    });
    // the screen stays on: there's nothing to touch while reciting
    const lock = navigator.wakeLock?.request("screen").catch(() => null);
    let ears: { stop: () => void } | null = null;
    session.stop = () => {
      session.stopped = true;
      this.#session = null;
      quiet();
      ears?.stop();
      for (const track of stream.getTracks()) track.stop();
      void lock?.then((held) => held?.release());
    };
    const { sura, aya } = this.#quran.ref(from);
    try {
      const stop = await here.listen(stream, { surah: sura, ayah: aya }, this.#hearing(session, from));
      ears = { stop: () => void stop() };
      if (session.stopped) return ears.stop();
    } catch (error) {
      if (session.stopped) return;
      this.#stop();
      return this.#say(t("reciteFailed", { error: (error as Error).message }), true);
    }
    while (!session.stopped) {
      if (Date.now() - Math.max(spoke, started) > GIVE_UP_MS) {
        this.#stop();
        return this.#say(t("reciteQuiet"));
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  /** What Tilawa hears, taken to the page. The mistakes heard last are told a little after it's stopped. */
  #hearing(session: Session, from: number): Hearing {
    const q = this.#quran;
    const heard: Attempt = this.#marks.begin(from, (verse) => q.shownOn(this.#reader.page).includes(verse));
    const at = ({ surah, ayah, word }: Word) => {
      const verse = q.index(surah, ayah);
      return { verse, word: Math.min(word, this.#words(verse).length) };
    };
    return {
      place: (word, first, ms) => {
        if (session.stopped) return;
        const place = at(word);
        const run = at(first);
        if (!heard.came({ ...place, from: run, at: ms })) return;
        this.#marked();
        // a verse whose start wasn't heard isn't one recited
        const begun = (run.word - 1) * 2 < this.#words(run.verse).length;
        this.#came(place, begun ? run.verse : run.verse + 1);
      },
      mistake: (id, kind, word, unsure) => {
        heard.mistake(id, { ...at(word), kind, unsure });
        this.#marked();
      },
      withdrawn: (id) => {
        heard.withdrawn(id);
        this.#marked();
      },
      behind: (ms) => {
        if (session.stopped) return;
        if (ms > TOO_FAR_MS) {
          this.#stop();
          this.#say(t("reciteTooSlow"), true);
        } else if (ms > BEHIND_MS) this.#say(t("reciteBehind"));
        else if (this.#status.textContent === t("reciteBehind")) this.#say("");
      },
      failed: (error) => {
        if (session.stopped) return;
        this.#stop();
        this.#say(t("reciteFailed", { error: error.message }), true);
      },
    };
  }

  /** Where a verse's words are among its text's pieces. */
  #words(verse: number): number[] {
    return wordsIn(this.#quran.data.uthmani[verse]);
  }

  /** The mistakes to show: with the words to check, or not. */
  #list(): Mistake[] {
    return this.#marks.list().filter((m) => !m.unsure || this.#doubts.on);
  }

  /** The mistakes on the page, and how many there are. */
  #marked(): void {
    const all = this.#list();
    const mistakes = all.filter((m) => !m.unsure);
    const now = all.map(({ verse, word, unsure }) => `${verse}:${word}${unsure ? "?" : ""}`).join(" ");
    if (now === this.#drawn) return; // told several times a second
    this.#drawn = now;
    // one more, not one taken away, nor one to check; those told once it's stopped are only marked
    const before = this.#told;
    this.#told = new Set(mistakes.map(({ verse, word }) => `${verse}:${word}`));
    if (this.#session && [...this.#told].some((mark) => !before.has(mark))) this.#knock.play();
    const [n, doubts] = [mistakes.length, all.length - mistakes.length];
    const counted = (check: "reciteDoubts" | "reciteDoubtsShort") =>
      [n && t("reciteMistakes", { n }), doubts && t(check, { n: doubts })]
        .filter(Boolean)
        .join(" · ")
        .replace(/\d+/g, (d) => num(Number(d)));
    this.#count.hidden = all.length === 0;
    this.#count.classList.toggle("unsure", n === 0);
    this.#count.textContent = counted(n ? "reciteDoubtsShort" : "reciteDoubts");
    this.#count.setAttribute("aria-label", counted("reciteDoubts"));
    this.#reader.setMarks(byVerse(mistakes), byVerse(all.filter((m) => m.unsure)));
  }

  /** The next mistake, or word to check: its verse selected on its page, and what was heard. */
  #next(): void {
    const mistakes = this.#list();
    if (!mistakes.length) return;
    this.#shown = (this.#shown + 1) % mistakes.length;
    const { verse, word, kind, unsure } = mistakes[this.#shown];
    const { aya } = this.#quran.ref(verse);
    const page = this.#quran.pageAt(verse, word === null ? 0 : this.#words(verse)[word - 1]);
    if (page !== this.#reader.page) this.#reader.goPage(page);
    this.#reader.select(verse);
    if (word === null) return this.#say(t("mistakeSkipped", { verse: num(aya) }));
    const text = this.#quran.data.uthmani[verse];
    const said = { word: text.split(" ")[wordsIn(text)[word - 1]] };
    if (unsure) this.#say((this.#check = t(kind === "skipped_passage" ? "checkFrom" : "checkWord", said)));
    else if (kind === "wrong_word") this.#say(t("mistakeWrong", said));
    else if (kind === "added_word") this.#say(t("mistakeAdded", said));
    else this.#say(t("mistakeOmitted", said));
  }

  /** The next page, if this one is said to its end and the voice has paused. */
  #pages(paused: boolean): void {
    const said = this.#turning;
    if (!said?.since || !(paused || Date.now() - said.since > TURN_MS)) return;
    if (this.#reader.mode !== "show") return void (this.#turning = null); // changed since: nothing to read ahead
    said.since = 0;
    if (said.rest === null) this.#along.go(said.verse + 1);
    else this.#along.go(said.verse, said.rest, said.page);
    this.#draw();
  }

  /** The reciter said `word` of `verse`, in one go since verse `first`. */
  #came({ verse, word }: { verse: number; word: number }, first: number): void {
    this.#say("");
    const pieces = this.#words(verse);
    const done = word >= pieces.length;
    const last = this.#last;
    this.#last = verse;
    const again: number[] = [];
    if (last !== null && verse < last) {
      // taken again from before: hidden again, to be recited from memory
      for (const i of this.#recited) if (i >= verse) again.push(i);
      for (const i of again) this.#recited.delete(i);
    } else if (last !== null && verse - last <= PASSED)
      for (let i = last; i < verse; i++) this.#recited.add(i);
    // a place is told once it's sure, a verse or two after they began there: those before it were recited too
    for (let i = first; i < verse; i++) this.#recited.add(i);
    if (done) this.#recited.add(verse);
    this.#ended = done ? verse : null;
    // reading from the page, the next one is needed once this one's last word is said: a verse's last, or, where it
    // runs over the page's end, one inside it
    const share = word / pieces.length;
    const page = this.#quran.pageAt(verse, pieces[word - 1]);
    const rest = done ? null : share;
    let next = page;
    if (rest !== null) next = this.#quran.pageAt(verse, pieces[word]);
    else if (verse + 1 < this.#quran.verseCount) next = this.#quran.pageAt(verse + 1, 0);
    const turn = this.#reader.mode === "show" && next !== page;
    // its last word is told while it's still drawn out: the page waits for the voice (#pages). Told again, or once
    // the page is turned, the word isn't gone back to
    if (!turn) this.#turning = null;
    else if (this.#turning?.verse !== verse || this.#turning.page !== next)
      this.#turning = { verse, page: next, since: Date.now(), rest };
    if (!turn || this.#turning!.since) this.#along.go(verse, share, page);
    this.#reader.reveal(this.#recited, again);
    this.#draw();
  }
}

/** The words to mark in each verse, or all of one skipped. */
function byVerse(mistakes: Mistake[]): Marked {
  const marks = new Map<number, Set<number> | "all">();
  for (const { verse, word } of mistakes) {
    const words = marks.get(verse) ?? new Set<number>();
    if (word === null) marks.set(verse, "all");
    else if (words !== "all") marks.set(verse, words.add(word));
  }
  return marks;
}
