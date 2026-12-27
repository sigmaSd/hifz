// The riwaya the page reads (src/riwayat.ts): the server says which (GET /riwaya: the config's), and the page
// loads its mushaf and its font. Another is chosen in the settings menu (app/ui/settings.ts): the server fetches
// it if it must (the desktop app's first time), the companion starts afresh on it, and the page loads again.
//
// Chats about another riwaya stay readable: their quotes are checked against their own riwaya's text
// (app/ui/main.ts), loaded here once the page is up.

import { Quran, type QuranData } from "../../src/quran.ts";
import { FIRST, RIWAYAT, riwayaOf, type Riwaya } from "../../src/riwayat.ts";
import type { RiwayaState } from "../../src/server/site.ts";

/** The family of the riwaya's own font, the Complex's (style.css --ar). */
const FAMILY = "Hifz Mushaf";

/** What the server says of the riwayat; the first alone where there's no server (the page alone, vp dev). */
export async function riwayaState(): Promise<RiwayaState> {
  try {
    const response = await fetch("/riwaya");
    if (response.ok) return (await response.json()) as RiwayaState;
  } catch {
    // no server
  }
  return { current: FIRST.id, ready: [FIRST.id], canFetch: false };
}

/** The riwaya read now. */
export const currentRiwaya = (state: RiwayaState): Riwaya => riwayaOf(state.current) ?? FIRST;

/** The riwaya's font (its text is made for it: its marks, its verse ends), and the one the page draws the verse
 *  numbers in, and Hafs (style.css): loading. */
export function mushafFont(riwaya: Riwaya): Promise<unknown> {
  const font = new FontFace(FAMILY, `url("/fonts/${riwaya.id}.ttf")`, { display: "swap" });
  document.fonts.add(font);
  return Promise.all([font.load(), document.fonts.load('1em "New Madina"')]);
}

/** The riwaya's mushaf. */
export async function loadQuran(riwaya: Riwaya): Promise<Quran> {
  const response = await fetch(`/quran/${riwaya.id}.json`);
  if (!response.ok) throw new Error(`${riwaya.id}.json: ${response.status}`);
  return new Quran((await response.json()) as QuranData);
}

/** Reads another riwaya: fetched and built first if it must be, then the page loads again. */
export async function chooseRiwaya(riwaya: Riwaya): Promise<void> {
  const response = await fetch("/riwaya", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: riwaya.id }),
  });
  if (!response.ok) {
    const { error } = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(error ?? `${response.status}`);
  }
  location.reload();
}

/**
 * The mushafs of the riwayat ready here but the one read, for chats about them: loaded once `load` is called (when
 * the companion is opened: such a chat can only be reached from it), each one once.
 */
export function otherMushafs(state: RiwayaState, current: Quran) {
  const loaded = new Map<string, Quran>([[current.data.riwaya, current]]);
  const loading = new Map<string, Promise<Quran | null>>();
  const get = (riwaya: Riwaya): Promise<Quran | null> => {
    const here = loaded.get(riwaya.id);
    if (here || !state.ready.includes(riwaya.id)) return Promise.resolve(here ?? null);
    let coming = loading.get(riwaya.id);
    if (!coming) {
      coming = loadQuran(riwaya).then(
        (quran) => {
          loaded.set(riwaya.id, quran);
          return quran;
        },
        () => {
          loading.delete(riwaya.id); // its chats' quotes go unchecked; asked for again when it's needed
          return null;
        },
      );
      loading.set(riwaya.id, coming);
    }
    return coming;
  };
  return {
    of: (riwaya: Riwaya): Quran | null => loaded.get(riwaya.id) ?? null,
    get,
    load() {
      for (const riwaya of RIWAYAT) void get(riwaya);
    },
  };
}
