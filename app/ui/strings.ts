// The page's words, in English: the source tools/i18n.ts puts in locales/app/hifz.pot, with notes for
// translators. Plain data (no imports), so the Node tool can read it; app/ui/i18n.ts serves it to the page.

import type { Source } from "../../src/i18n.ts";

export const UI_SOURCE = {
  // the bar above the mushaf
  appName: "Hifz",
  choosePlace: "Choose a sura, page or juz",
  pageJuz: "Page {page} · Juz {juz}",
  previousPage: "Previous page",
  nextPage: "Next page",
  testMode: "Test mode",
  modeShow: "Read",
  modeFirst: "First word",
  modeHidden: "Hidden",
  study: "Study",
  studyDue: { one: "{n} page to review today", other: "{n} pages to review today" },
  listen: "Listen",
  language: "Language",
  // the recitation player
  play: "Play",
  pause: "Pause",
  reciter: "Reciter",
  repeatOff: "No repeat",
  repeatVerse: "Repeat verse",
  repeatPage: "Repeat page",
  closePlayer: "Close the player",
  verseOf: "{sura}, verse {aya}",
  audioFailed: "The recitation couldn't be played. Check the connection.",
  // the picker
  findPlace: "Sura, page or juz",
  goPage: "Page {page}",
  goJuz: "Juz {juz}",
  noPlace: "No sura matches",
  // the mushaf
  loading: "Loading the Quran…",
  loadFailed: "The Quran text could not be loaded. Reload the page.",
  suraHead: "Surah {name}",
  suraNumber: "Sura {n}",
  versesCount: { one: "{n} verse", other: "{n} verses" },
  meccan: "Meccan",
  medinan: "Medinan",
  tapToReveal: "Tap to reveal",
  // the selected verse
  meaning: "Meaning",
  similarVerses: "Similar verses",
  testFromHere: "Test me from here",
  askAbout: "Ask…",
  mistake: "Mistake",
  mistakeTitle: "I got this verse wrong: review its page again tomorrow",
  noted: "Noted",
  clearSelection: "Clear selection",
  askMeaning:
    "Explain {ref} word by word, and how it connects to the verses around it, to help me memorize it.",
  askSimilar: "Which verses are similar to {ref}, and how do I tell them apart?",
  askTest: "Test me from {ref}: hide the text and ask me how it continues.",
  openVerse: "Open {ref} in the mushaf",
  // the panes and the companion
  mushaf: "Mushaf",
  companion: "Companion",
  chatWidth: "Chat width",
  chatWidthTitle: "Drag to resize the chat (double-click: back to the usual size)",
  chatHint:
    "Ask about the verse you selected: its meaning word by word, the verses that look like it, or ask to be tested. Every verse comes from the verified text.",
  // study
  today: "Today",
  thisPage: "This page",
  mistakes: "Mistakes",
  close: "Close",
  pageOf: "Page {page} · {sura}",
  openPage: "Open this page",
  good: "Good",
  hard: "Hard",
  newPage: "New",
  newHint: "Learn it, then mark it memorized.",
  memorized: "Memorized",
  recent: "Recent",
  recentHint: "Memorized this past week: recite each one every day.",
  review: "Review",
  reviewHint: "Older pages due today: recite, then say how it went.",
  nothingYet:
    "Nothing memorized yet. Mark pages as you learn them, or the ones you already know below, and their reviews will show up on the right days.",
  knownPages: "Pages I already know",
  fromPage: "From page",
  toPage: "To page",
  to: "to",
  markMemorized: "Mark memorized",
  knownHint: "Their first reviews are spread over the next two weeks.",
  notMarked: "Not marked memorized.",
  iMemorized: "I've memorized this page",
  memorizedOn: "Memorized {date}. Next review {due}.",
  reviewsCount: { one: "{n} review so far.", other: "{n} reviews so far." },
  reviewedNow: "Reviewed now:",
  notMemorized: "Not memorized",
  mistakesHere: "Mistakes here",
  similarHint: "Verses on this page that look like others: the places memorizers slip.",
  noneOnPage: "None on this page.",
  noMistakes:
    "None yet. In a test, select the verse you got wrong and press Mistake: it's marked in the mushaf, and its page comes back for review tomorrow.",
  mistakeOn: "Page {page} · {date}",
  remove: "Remove",
} satisfies Record<string, Source>;

/** Notes for translators (the "#." lines of the catalogs): what a {name} is, where a word appears. */
export const UI_NOTES: Partial<Record<keyof typeof UI_SOURCE, string>> = {
  suraNumber:
    "Under a sura's name at its start in the mushaf: its number in the mushaf's order (23 for Al-Mu'minun)",
  appName: "The app's name, in the browser tab",
  pageJuz: "Under the sura's name in the bar: the mushaf page shown and its juz",
  modeShow: "A test mode: the whole text shown",
  modeFirst: "A test mode: only each verse's first word shown",
  modeHidden: "A test mode: all the text hidden",
  suraHead: "The title above a sura's start in the mushaf; {name} is the sura's name",
  askMeaning: "Sent to the companion as the reader's question; {ref} is a verse like 2:255",
  askSimilar: "Sent to the companion as the reader's question; {ref} is a verse like 2:255",
  askTest: "Sent to the companion as the reader's question; {ref} is a verse like 2:255",
  memorizedOn: "{date} and {due} are dates",
  mistakeOn: "A mistake in the list: its page, and the day it was made",
  to: "Between two page numbers: from page … to …",
  verseOf: "The verse being recited, in the player: {sura} is the sura's name, {aya} the verse's number",
};

export type Key = keyof typeof UI_SOURCE;
