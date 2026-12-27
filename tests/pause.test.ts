// The voice's pauses (src/pause.ts), from moments of loudness like the page's.

import { expect, test } from "vite-plus/test";
import { Pause } from "../src/pause.ts";

const heard = (levels: number[]) => {
  const pause = new Pause();
  for (const level of levels) pause.moment(level);
  return pause.now;
};
const many = (level: number, times: number) => Array.from({ length: times }, () => level);

test("pause: a voice that stops has paused after a moment, not at once", () => {
  expect(heard([...many(0.8, 20), ...many(0.1, 4)])).toBe(false);
  expect(heard([...many(0.8, 20), ...many(0.1, 5)])).toBe(true);
  expect(heard([...many(0.8, 20), ...many(0.1, 9), 0.8])).toBe(false);
});

test("pause: a word drawn out, softer to its end, isn't one", () => {
  expect(heard([...many(0.8, 20), ...many(0.6, 60)])).toBe(false);
  expect(heard(many(0, 30))).toBe(false); // nothing said yet
});

test("pause: a voice in a loud room still pauses", () => {
  expect(heard([...many(0.95, 20), ...many(0.5, 6)])).toBe(true);
});
