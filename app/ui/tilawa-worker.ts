// Tilawa (https://github.com/yazinsai/tilawa, MIT) in a thread of its own, so that the page stays smooth while
// it listens: a speech model that writes down the sounds of a recitation, finds where they are in the mushaf of
// Hafs, word by word, and tells the words left out, changed or added. All of it runs on this device, from the
// app's own files (tools/fetch-tilawa.ts). app/ui/tilawa.ts talks to it.

import type { EngineEvent, SessionPolicy, Tilawa, TilawaSession } from "@tilawa/core";
import { createTilawa } from "@tilawa/core/web";
import type { FromTilawa, ToTilawa, Kind } from "./tilawa.ts";

/** Its files are the app's, read from its own server: nothing to keep in the browser too. */
const nowhere = {
  get: async () => null,
  put: async () => {},
  delete: async () => {},
  keys: async () => [],
};

let tilawa: Tilawa | null = null;
/** The recitation under way: its take, and how long the sessions it had before this one lasted, in ms, and how many. */
let current: { take: number; session: TilawaSession; before: number; nth: number; ms: number } | null = null;
/** The work under way: each piece of sound waits for the one before. */
let chain: Promise<unknown> = Promise.resolve();

const tell = (message: FromTilawa) => postMessage(message);
const failed = (error: unknown, take?: number) =>
  tell({ take, error: error instanceof Error ? error.message : String(error) });

/** Where it could be, for one who recites from anywhere to find the place. */
function found(take: number, event: EngineEvent): void {
  if (event.type !== "position" || (event.state !== "locked" && event.state !== "ambiguous")) return;
  const sure = event.state === "locked";
  const all = sure ? event.observed.slice(0, 1) : (event.hypotheses ?? event.observed);
  tell({ take, sure, places: all.map(({ span }) => ({ from: span.start, to: span.end })) });
}

/** A mistake is told as soon as the next word is heard, not two verses later: whoever goes back and puts it right
 *  has its mark taken away (./reciter.ts). As sure as waiting, and more are found (docs/development.md). */
const AT_ONCE: SessionPolicy = { confirm: { after: "next-word" }, confirmOmission: { afterWords: 1 } };

/** What it says, as the page wants it: the place once it's sure, and the mistakes once it has judged them: confirmed,
 *  or too unclear to tell (one only suspected is as often as not taken back). */
function heard(take: number, event: EngineEvent, before: number, nth: number): void {
  if (event.type === "position") {
    const [first] = event.observed;
    if (event.state !== "locked" || !first) return;
    tell({ take, at: before + event.timeMs, word: first.word, from: first.span.start });
  } else if (event.type === "checker") {
    // each session numbers its own from the start
    const id = `${nth} ${event.id}`;
    if (event.state === "confirmed" || event.state === "uncertain") {
      const unsure = event.state === "uncertain";
      tell({ take, mistake: id, kind: event.errorClass as Kind, word: event.location, unsure });
    } else if (event.state !== "suspected") tell({ take, withdrawn: id });
  }
}

addEventListener("message", ({ data }: MessageEvent<ToTilawa>) => {
  if ("load" in data) {
    // telemetry: it would count the sessions for its makers; Hifz tells nobody anything
    createTilawa({
      telemetry: false,
      assetBase: "/tilawa/",
      wasmPaths: "/tilawa/ort/",
      storage: nowhere,
    }).then(
      (made) => {
        tilawa = made;
        tell({ ready: true });
      },
      (error) => failed(error),
    );
  } else if ("start" in data) {
    const { take, start } = data;
    work(take, () => {
      current?.session.dispose();
      begin(take, start);
    });
  } else if ("again" in data) {
    const { take, again } = data;
    work(take, async () => {
      if (current?.take !== take) return;
      const { session, before, nth, ms } = current;
      await session.end(); // what it heard last is told
      session.dispose();
      begin(take, again, before + ms, nth + 1);
    });
  } else if ("samples" in data) {
    const { take, samples, rate } = data;
    const ms = (samples.length / rate) * 1000;
    work(take, async () => {
      if (current?.take !== take) return;
      current.ms += ms;
      await current.session.pushAudio(samples, rate);
    }).then(() => tell({ take, heard: ms }));
  } else {
    const { take } = data;
    work(take, async () => {
      if (current?.take !== take) return;
      const { session } = current;
      current = null;
      try {
        await session.end();
      } finally {
        session.dispose(); // what it kept of the sound is much
      }
    }).then(() => tell({ take, ended: true }));
  }
});

/** Work for a recitation, after what's under way. */
function work(take: number, what: () => void | Promise<void>): Promise<void> {
  const done = chain.then(what).catch((error) => failed(error, take));
  chain = done;
  return done;
}

/** A session listens for a recitation: told where it starts, it's surer of the mistakes; the reader may still go
 *  anywhere. */
function begin(take: number, start: { surah: number; ayah: number } | null, before = 0, nth = 0): void {
  const session = start
    ? tilawa!.startMemorization({ from: start, to: { surah: 114, ayah: 6 } }, AT_ONCE)
    : tilawa!.startFreeRecitation();
  session.subscribe((event) => (start ? heard(take, event, before, nth) : found(take, event)));
  current = { take, session, before, nth, ms: 0 };
}
