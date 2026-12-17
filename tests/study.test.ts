import { expect, test } from "vite-plus/test";
import {
  addDays,
  emptyStudy,
  memorize,
  memorizeKnown,
  parseStudy,
  review,
  slip,
  todays,
  unmemorize,
} from "../src/study.ts";

const day1 = "2026-12-01";

test("study: dates move by local days, across months and years", () => {
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
});

test("study: a new page is recent for a week, then old and due by its interval", () => {
  const study = emptyStudy("qalun");
  memorize(study, 1, day1);
  memorize(study, 2, day1);
  // the day it's memorized: nothing to review yet, and the next new page is 3
  expect(todays(study, day1)).toEqual({ next: 3, recent: [], old: [] });
  // the days after: recent, every day, unless already reviewed that day
  const day2 = addDays(day1, 1);
  expect(todays(study, day2).recent).toEqual([1, 2]);
  review(study, 1, "good", day2);
  expect(todays(study, day2).recent).toEqual([2]);
  expect(todays(study, addDays(day1, 3)).recent).toEqual([1, 2]);
  // after a week: old, due when its interval says
  const later = addDays(day1, 8);
  expect(todays(study, later)).toMatchObject({ recent: [], old: [1, 2] });
});

test("study: good doubles the wait, hard and slips bring it back to tomorrow", () => {
  const study = emptyStudy("qalun");
  memorize(study, 10, day1);
  review(study, 10, "good", day1);
  expect(study.pages[10]).toMatchObject({ interval: 2, due: addDays(day1, 2), reviews: 1 });
  review(study, 10, "good", day1);
  review(study, 10, "good", day1);
  expect(study.pages[10].interval).toBe(8);
  for (let n = 0; n < 10; n++) review(study, 10, "good", day1);
  expect(study.pages[10].interval).toBe(90);
  review(study, 10, "hard", day1);
  expect(study.pages[10]).toMatchObject({ interval: 1, due: addDays(day1, 1) });
  review(study, 10, "good", day1);
  slip(study, 1234, 10, day1);
  expect(study.pages[10]).toMatchObject({ interval: 1, due: addDays(day1, 1) });
  expect(study.slips).toEqual([{ index: 1234, page: 10, day: day1 }]);
  // a slip on a page not memorized is only noted
  slip(study, 5, 1, day1);
  expect(study.pages[1]).toBeUndefined();
});

test("study: the next page follows the last memorized, wrapping to the first gap", () => {
  const study = emptyStudy("qalun");
  expect(todays(study, day1).next).toBe(1);
  memorize(study, 604, day1);
  expect(todays(study, day1).next).toBe(1);
  memorize(study, 1, day1);
  unmemorize(study, 604);
  expect(todays(study, day1).next).toBe(2);
});

test("study: what the browser kept is read back; anything else starts afresh", () => {
  const study = emptyStudy("qalun");
  memorize(study, 5, day1);
  expect(parseStudy(JSON.stringify(study), "qalun", true)).toEqual(study);
  expect(parseStudy(null, "qalun", true)).toEqual(emptyStudy("qalun"));
  expect(parseStudy("{bad", "qalun", true)).toEqual(emptyStudy("qalun"));
  expect(parseStudy(JSON.stringify({ version: 2 }), "qalun", true)).toEqual(emptyStudy("qalun"));
});

test("study: each riwaya's own; one kept before Hifz had riwayat is the first riwaya's", () => {
  const before = { version: 1, pages: { 5: { since: day1, due: day1, interval: 1, reviews: 0 } }, slips: [] };
  // Qalun's, as kept until now: still there, now saying whose it is
  expect(parseStudy(JSON.stringify(before), "qalun", true)).toEqual({ ...before, riwaya: "qalun" });
  // another riwaya doesn't take it, nor one that says it's another's
  expect(parseStudy(JSON.stringify(before), "hafs", false)).toEqual(emptyStudy("hafs"));
  const hafs = emptyStudy("hafs");
  memorize(hafs, 7, day1);
  expect(parseStudy(JSON.stringify(hafs), "hafs", false)).toEqual(hafs);
  expect(parseStudy(JSON.stringify(hafs), "qalun", true)).toEqual(emptyStudy("qalun"));
});

test("study: pages known from before are old at once, their reviews spread over two weeks", () => {
  const study = emptyStudy("qalun");
  memorize(study, 3, day1);
  memorizeKnown(study, 2, 50, day1);
  expect(study.pages[3].since).toBe(day1); // already marked: kept
  expect(Object.keys(study.pages)).toHaveLength(49);
  const today = todays(study, day1);
  expect(today.recent).toEqual([]);
  expect(today.old.length).toBeGreaterThan(0);
  expect(today.old.length).toBeLessThanOrEqual(4);
  expect(today.next).toBe(51);
});
