// The readings (riwayat) Hifz offers: each one a set of data, and nothing in the code is any one's. A riwaya is
// the King Fahd Complex's package for it (its font, and a Word file with the whole text as its mushaf is
// printed, page by page and line by line: src/data.ts builds the page's data from it), the verse count it
// numbers by (checked when the text is built), where its juz' start, the recitations in it, and what the
// companion is told about it. Another one (Warsh 'an Nafi', say: the Complex publishes it the same way) is
// another entry here.
//
// Everything that keeps a verse says which riwaya it's in (its id): the study, the saved view, the chats, the
// recitations' timings and the ones kept on the device.

import type { Reciter } from "./recitation.ts";

export type Riwaya = {
  /** In storage keys, file names and addresses: never changed once released. */
  id: string;
  name: { ar: string; en: string };
  /**
   * The Complex's package (https://qurancomplex.gov.sa/fonts): fetched from its own site, refused unless its
   * SHA-256 is the one its download page gives.
   */
  package: { url: string; sha256: string; page: string };
  /** The verse count it numbers by, and the verses that makes: the text is refused with any other number. */
  count: { name: string; verses: number };
  /**
   * Where each juz' starts, [sura, aya]: the Word file doesn't say. Each is checked against the text: a
   * sura's first verse, or one starting with the hizb sign (۞).
   */
  juz: [number, number][];
  /** The recordings with verse timings in this riwaya's own numbering, the first the default. */
  reciters: Reciter[];
  /** What the companion is told about this reading (src/companion.ts): English, read by the model. */
  companion: {
    /** The mushaf: whose reading, its count, how its numbers differ from what the model may remember. */
    mushaf: string;
    /** Why it must never quote from memory, for this reading. */
    memory: string;
    /** Its tajweed. */
    tajweed: string;
    /** How to read the classical books' verse numbers and readings for it. */
    books: string;
  };
};

const QALUN: Riwaya = {
  id: "qalun",
  name: { ar: "قالون عن نافع", en: "Qalun 'an Nafi'" },
  package: {
    url: "https://qurancomplex.gov.sa/files/fonts/qalun-3.0.zip",
    sha256: "db8b4aa65797431af98fed3cfb5ed9b402c2f6adef3dbf631dc277f9e7884bae",
    page: "https://qurancomplex.gov.sa/fonts/qalun",
  },
  count: { name: "Madinan", verses: 6214 },
  // the starts in the Complex's earlier Qalun data (v10, 2021: its "jozz" column), but for the two that 3.0
  // moves with its hizb signs (۞): the 20th from 27:58 to 27:61, the 22nd from 33:31 to 33:28
  juz: [
    [1, 1],
    [2, 141],
    [2, 251],
    [3, 91],
    [4, 24],
    [4, 147],
    [5, 84],
    [6, 112],
    [7, 87],
    [8, 41],
    [9, 94],
    [11, 6],
    [12, 53],
    [15, 1],
    [17, 1],
    [18, 74],
    [21, 1],
    [23, 1],
    [25, 21],
    [27, 61],
    [29, 46],
    [33, 28],
    [36, 27],
    [39, 31],
    [41, 46],
    [46, 1],
    [51, 31],
    [58, 1],
    [67, 1],
    [78, 1],
  ],
  // mp3quran.net is the one source found (December 2026) with Qalun recordings by known reciters timed in
  // Qalun's own numbering
  reciters: [
    {
      id: "husary",
      riwaya: "qalun",
      read: 270,
      name: { ar: "محمود خليل الحصري", en: "Mahmoud Khalil al-Husary" },
      folder: "https://cdn.mp3quran.net/audio/mahmoud-husary/r5/",
    },
    {
      id: "hudhaifi",
      riwaya: "qalun",
      read: 75,
      name: { ar: "علي الحذيفي", en: "Ali al-Hudhaifi" },
      folder: "https://cdn.mp3quran.net/audio/ali-hudhaifi/r2/",
    },
    {
      id: "dokali",
      riwaya: "qalun",
      read: 208,
      name: { ar: "الدوكالي محمد العالم", en: "ad-Dokali Muhammad al-Alim" },
      folder: "https://cdn.mp3quran.net/audio/dokali-alim/r1/",
    },
  ],
  companion: {
    mushaf:
      "The mushaf is the riwaya of Qalun 'an Nafi' (the reading of Tunisia and Libya), in the Madinan verse count: 6,214 verses. Its verse numbers differ from Hafs's in places (Al-Fatiha's basmala isn't a verse; Al-Baqara has 285 verses, and the first sentence of Ayat al-Kursi is a verse of its own, 2:253), so use the numbers your tools give, never ones you remember. Its wording differs from Hafs's in places too.",
    memory: "what you remember is mostly Hafs's text, and the user memorizes Qalun's",
    tajweed:
      "the rules are Qalun's (for example his way with hamzas, and the optional joining of the plural mim). Don't assume a Hafs rule applies; say when you're unsure.",
    books:
      "- The books usually number verses by the Kufan count (Hafs's): find the verse they mean by its words, and give the user Qalun's number from your tools.\n- For Qalun's reading of a word, search the qira'at books (التجويد والقراءات) for Nafi' and Qalun (نافع، قالون).",
  },
};

const HAFS: Riwaya = {
  id: "hafs",
  name: { ar: "حفص عن عاصم", en: "Hafs 'an Asim" },
  package: {
    url: "https://qurancomplex.gov.sa/files/fonts/hafs-3.0.zip",
    sha256: "db6329e457b912e012160ec1eaa5cf15bd2116f47ea0f466a6c8951ea5f95c29",
    page: "https://qurancomplex.gov.sa/fonts/hafs",
  },
  count: { name: "Kufan", verses: 6236 },
  // Tanzil's (data/tanzil/quran-data.js, QuranData.Juz: the Madinah mushaf's, in Hafs's numbering)
  juz: [
    [1, 1],
    [2, 142],
    [2, 253],
    [3, 93],
    [4, 24],
    [4, 148],
    [5, 82],
    [6, 111],
    [7, 88],
    [8, 41],
    [9, 93],
    [11, 6],
    [12, 53],
    [15, 1],
    [17, 1],
    [18, 75],
    [21, 1],
    [23, 1],
    [25, 21],
    [27, 56],
    [29, 46],
    [33, 31],
    [36, 28],
    [39, 32],
    [41, 47],
    [46, 1],
    [51, 31],
    [58, 1],
    [67, 1],
    [78, 1],
  ],
  // mp3quran.net's murattal recordings in Hafs, timed verse by verse in its count (al-Hudhaifi's and
  // ash-Shuraim's are timed with a verse fewer in a sura: refused), the slowest first, for memorizing
  reciters: [
    {
      id: "husary-hafs",
      riwaya: "hafs",
      read: 118,
      name: { ar: "محمود خليل الحصري", en: "Mahmoud Khalil al-Husary" },
      folder: "https://cdn.mp3quran.net/audio/mahmoud-husary/r1/",
    },
    {
      id: "minshawi",
      riwaya: "hafs",
      read: 112,
      name: { ar: "محمد صديق المنشاوي", en: "Muhammad Siddiq al-Minshawi" },
      folder: "https://cdn.mp3quran.net/audio/muhammad-minshawi/r1/",
    },
    {
      id: "abdulbasit",
      riwaya: "hafs",
      read: 53,
      name: { ar: "عبد الباسط عبد الصمد", en: "Abdul Basit Abdus Samad" },
      folder: "https://cdn.mp3quran.net/audio/abdulbasit-abdulsamad/r3/",
    },
    {
      id: "afasy",
      riwaya: "hafs",
      read: 123,
      name: { ar: "مشاري العفاسي", en: "Mishary al-Afasy" },
      folder: "https://cdn.mp3quran.net/audio/mishary-alafasy/r1/",
    },
  ],
  companion: {
    mushaf:
      "The mushaf is the riwaya of Hafs 'an Asim, in the Kufan verse count: 6,236 verses (Al-Fatiha's basmala is its first verse; Al-Baqara has 286). Use the verse numbers your tools give.",
    memory:
      "what you remember may be from another printing or another reading, and a near miss is still wrong",
    tajweed: "the rules are Hafs's, by way of ash-Shatibiyya; say when you're unsure.",
    books:
      "- The books usually number verses by the Kufan count, the mushaf's own; when one numbers otherwise, find the verse by its words and give the user the number from your tools.",
  },
};

/** Every riwaya, the first the one Hifz opens with (and the one data from before riwayat belongs to). */
export const RIWAYAT: Riwaya[] = [QALUN, HAFS];

/** The riwaya everything kept before Hifz had riwayat is in. */
export const FIRST = RIWAYAT[0];

export const riwayaOf = (id: unknown): Riwaya | undefined => RIWAYAT.find((r) => r.id === id);

/** Every reciter, of every riwaya. */
export const ALL_RECITERS: Reciter[] = RIWAYAT.flatMap((r) => r.reciters);

/**
 * Where the page keeps something of a riwaya's in its storage (the study, the page read, the view, the
 * reciter): the first riwaya's under the name it had before Hifz had riwayat (`base`, so what users kept
 * then is still theirs), another's under `<base>.<id>`.
 */
export const storageKey = (base: string, riwaya: Riwaya): string =>
  riwaya.id === FIRST.id ? base : `${base}.${riwaya.id}`;

/**
 * What a chat is about, to reopen it and show in the History (acp-chat's `about.key`): "hifz", as every chat
 * before Hifz had riwayat, for the first riwaya; "hifz.<id>" for another.
 */
export const chatKey = (riwaya: Riwaya): string => storageKey("hifz", riwaya);

/** The riwaya a chat is about, from its key (chatKey); undefined for a chat that isn't Hifz's. */
export const chatRiwaya = (key: string | undefined): Riwaya | undefined =>
  RIWAYAT.find((riwaya) => chatKey(riwaya) === key);
