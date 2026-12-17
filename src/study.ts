// What you've memorized and when to review it, by mushaf page (memorizers learn and review by page), and the
// slips you made (a verse you got wrong in a test). Pure: the page keeps it in the browser (app/ui/study.ts)
// and the tests check the schedule.
//
// The day's work follows the usual hifz routine:
//   new      the next page after the last one memorized
//   recent   pages memorized in the last RECENT_DAYS days: every day, until they settle
//   old      older pages whose review is due: each good review doubles the wait (up to MAX_DAYS), a hard one
//            brings it back to tomorrow, and a slip in a test does too
//
// Each riwaya has a study of its own: its pages hold other verses than another's, and a slip's verse is
// numbered in its mushaf.

export type PageState = {
  /** The day it was memorized (YYYY-MM-DD, local). */
  since: string;
  /** The day its next review is due. */
  due: string;
  /** Days until the next review after a good one: doubled each time. */
  interval: number;
  reviews: number;
  /** The day it was last reviewed. */
  last?: string;
};

export type Slip = { index: number; page: number; day: string };

export type Study = {
  version: 1;
  /** The riwaya whose mushaf its pages and verses are (src/riwayat.ts): kept since Hifz has riwayat, the first
   *  one's when it isn't. */
  riwaya?: string;
  pages: Record<string, PageState>;
  slips: Slip[];
};

export const RECENT_DAYS = 7;
export const MAX_DAYS = 90;

export const emptyStudy = (riwaya: string): Study => ({ version: 1, riwaya, pages: {}, slips: [] });

/** A local date as YYYY-MM-DD. */
export function dayOf(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
}

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return dayOf(new Date(y, m - 1, d + days));
}

const daysBetween = (from: string, to: string) => {
  const [a, b] = [from, to].map((day) => {
    const [y, m, d] = day.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  });
  return Math.round((b - a) / 86_400_000);
};

/** Marks a page memorized today: reviewed from tomorrow. */
export function memorize(study: Study, page: number, today: string): void {
  study.pages[page] = { since: today, due: addDays(today, 1), interval: 1, reviews: 0 };
}

/**
 * Pages known from before (from…to, the ones not marked yet): old pages at once, their first reviews spread
 * over the next two weeks, a few a day, rather than all due together.
 */
export function memorizeKnown(study: Study, from: number, to: number, today: string): void {
  const since = addDays(today, -(RECENT_DAYS + 1));
  let k = 0;
  for (let page = Math.max(1, from); page <= Math.min(604, to); page++) {
    if (study.pages[page]) continue;
    study.pages[page] = { since, due: addDays(today, k % 14), interval: 14, reviews: 0 };
    k++;
  }
}

/** No longer memorized (or marked by mistake). */
export function unmemorize(study: Study, page: number): void {
  delete study.pages[page];
}

/** A review of a page: good doubles the wait before the next, hard brings it back to tomorrow. */
export function review(study: Study, page: number, how: "good" | "hard", today: string): void {
  const state = study.pages[page];
  if (!state) return;
  state.interval = how === "good" ? Math.min(MAX_DAYS, Math.max(2, state.interval * 2)) : 1;
  state.due = addDays(today, state.interval);
  state.last = today;
  state.reviews++;
}

/** A verse got wrong: noted, and its page (if memorized) is reviewed again tomorrow. */
export function slip(study: Study, index: number, page: number, today: string): void {
  study.slips.push({ index, page, day: today });
  const state = study.pages[page];
  if (state) {
    state.interval = 1;
    state.due = addDays(today, 1);
  }
}

export function removeSlip(study: Study, at: number): void {
  study.slips.splice(at, 1);
}

/** Today's work: the next new page, the recent pages, the old ones due (each list in page order). */
export function todays(
  study: Study,
  today: string,
): { next: number | null; recent: number[]; old: number[] } {
  const recent: number[] = [];
  const old: number[] = [];
  for (const [key, state] of Object.entries(study.pages)) {
    if (state.last === today) continue; // done today
    const page = Number(key);
    if (daysBetween(state.since, today) <= RECENT_DAYS) {
      if (state.since !== today) recent.push(page);
    } else if (state.due <= today) old.push(page);
  }
  const memorized = Object.keys(study.pages).map(Number);
  const after = memorized.length > 0 ? Math.max(...memorized) + 1 : 1;
  let next: number | null = null;
  for (let page = after; page <= 604; page++) {
    if (!study.pages[page]) {
      next = page;
      break;
    }
  }
  if (next === null)
    for (let page = 1; page <= 604 && next === null; page++) if (!study.pages[page]) next = page;
  return { next, recent: recent.sort((a, b) => a - b), old: old.sort((a, b) => a - b) };
}

/**
 * Reads what the browser kept for the riwaya (`first`: whether it's the one studies from before Hifz had
 * riwayat belong to); anything unreadable, or another riwaya's, starts afresh.
 */
export function parseStudy(text: string | null, riwaya: string, first: boolean): Study {
  try {
    const study = JSON.parse(text ?? "") as Partial<Study>;
    if (study?.version === 1 && study.pages && Array.isArray(study.slips)) {
      const of = study.riwaya ?? (first ? riwaya : undefined);
      if (of === riwaya) return { ...(study as Study), riwaya };
    }
  } catch {
    // nothing kept, or not ours
  }
  return emptyStudy(riwaya);
}
