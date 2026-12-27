// Where someone reciting is (src/follow.ts), worked out in a thread of its own, so that the page doesn't freeze
// while the words heard are looked for in the whole mushaf. The first message is the mushaf, then where a
// recitation is expected to start, and each text heard, answered with the place.

import { Follower } from "../../src/follow.ts";
import { Quran, type QuranData } from "../../src/quran.ts";

/** What the page sends: the mushaf once, a verse to start from, what was heard (and the page looked at). */
export type ToFollowWorker =
  | { mushaf: QuranData }
  | { start: number }
  | { heard: string; shown: [number, number] | null };

let follower: Follower | null = null;

addEventListener("message", ({ data }: MessageEvent<ToFollowWorker>) => {
  if ("mushaf" in data) follower = new Follower(new Quran(data.mushaf));
  else if ("start" in data) follower?.start(data.start);
  else if (follower) postMessage(follower.heard(data.heard, data.shown));
});
