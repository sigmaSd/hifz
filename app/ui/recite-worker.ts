// Which verse is being recited (src/recite.ts), worked out in a thread of its own: aligning what's heard against
// the whole mushaf takes a phone up to half a second, which in the page would freeze the bars that follow the
// voice (app/ui/picker.ts). The first message is the mushaf, each one after it the text heard so far, answered
// with the verses it could be.

import { Quran, type QuranData } from "../../src/quran.ts";
import { Recitation } from "../../src/recite.ts";

/** What the page sends: the mushaf once, then what was heard. */
export type ToReciteWorker = { mushaf: QuranData } | { heard: string; limit: number };

let recitation: Recitation | null = null;

addEventListener("message", ({ data }: MessageEvent<ToReciteWorker>) => {
  if ("mushaf" in data) recitation = new Recitation(new Quran(data.mushaf));
  else if (recitation) postMessage(recitation.heard(data.heard, data.limit));
});
