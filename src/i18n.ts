// The app's language. The English text lives in the code (app/ui/i18n.ts: the page's words, and acp-chat's
// panel's); other languages are gettext catalogs, locales/app/<code>.po, that translators edit with Poedit or
// on Weblate. tools/i18n.ts keeps locales/app/hifz.pot and them up to date; each entry's key is its msgctxt.
// The page builds its catalogs in (app/ui/i18n.ts). Nothing here touches the disk or the DOM.

import { pluralRule, type Translations } from "./po.ts";

/** An English entry: a sentence with {names}, or a sentence per count ({n}). */
export type Source = string | { one: string; other: string };
type Vars = Record<string, unknown>;

/** The language to use: the setting, or with "auto" the computer's first preferred one we have. */
export function resolveLang(
  setting: string | undefined,
  systemLocales: readonly string[],
  available: string[],
) {
  if (setting && available.includes(setting)) return setting;
  for (const l of systemLocales) {
    const full = l.replace("_", "-");
    if (available.includes(full)) return full;
    const base = full.toLowerCase().split("-")[0];
    if (available.includes(base)) return base;
  }
  return "en";
}

/** Right-to-left languages among those the app could be translated to. */
export const isRtlLang = (lang: string) =>
  ["ar", "fa", "he", "ur", "ps", "ckb", "yi"].includes(lang.split("-")[0]);

/** A language's name in itself ("Français", "العربية"), for the language menu. */
export function nativeName(code: string): string {
  try {
    const n = new Intl.DisplayNames([code], { type: "language" }).of(code);
    if (n && n !== code) return n[0].toLocaleUpperCase(code) + n.slice(1);
  } catch {
    /* an unknown code: shown as it is */
  }
  return code;
}

/** French typography: a no-break space before : ; ? ! and inside « », so they never start a line. */
export function typography(lang: string, s: string): string {
  if (!lang.startsWith("fr")) return s;
  return s.replace(/ ([:;?!»])/g, "\u00a0$1").replace(/« /g, "«\u00a0");
}

/** Fill {name} placeholders. */
export function fill(s: string, vars: Vars = {}): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/**
 * Looks words up: the language's catalog, else the English source. A translation with < > or " in it is
 * ignored (it would be markup in the window: catalogs come from contributors); tests/i18n.test.ts keeps the
 * shipped ones clean.
 */
export class Translator {
  readonly lang: string;
  readonly #source: Record<string, Source>;
  readonly #strings: Record<string, string | string[]>;
  readonly #pick: (n: number) => number;

  constructor(lang: string, source: Record<string, Source>, tr: Translations | null) {
    this.lang = lang;
    this.#source = source;
    this.#strings = tr?.strings ?? {};
    this.#pick = pluralRule(tr?.plural).pick;
  }

  t(key: string, vars: Vars = {}): string {
    const src = this.#source[key];
    if (src === undefined) return key;
    const tr = this.#strings[key];
    let s: string | undefined;
    if (typeof src === "string") s = typeof tr === "string" ? tr : undefined;
    else if (Array.isArray(tr)) s = tr[this.#pick(Number(vars.n))];
    if (!s || /[<>"]/.test(s)) s = typeof src === "string" ? src : Number(vars.n) === 1 ? src.one : src.other;
    return typography(this.lang, fill(s, vars));
  }
}
