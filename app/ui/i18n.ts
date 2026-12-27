// The page's words: the English (app/ui/strings.ts), and the other languages' catalogs
// (locales/app/<code>.po), built into the page. Arabic is the page's language unless the reader chose English
// (kept in the browser). Also numbers and dates in the page's language, and the sura names as the page's
// language writes them. Translations are plain text: markup is added around them.

import { isRtlLang, Translator } from "../../src/i18n.ts";
import { parsePo, translations, type Translations } from "../../src/po.ts";
import arabic from "../../locales/app/ar.po?raw";
import { type Key, UI_SOURCE } from "./strings.ts";

export type { Key };

/** The languages the page has, the first its default. */
export const LANGUAGES = ["ar", "en"];
const CATALOGS: Record<string, string> = { ar: arabic };
const KEY = "hifz.lang";

let tr = new Translator("en", UI_SOURCE, null);
export const uiLang = () => tr.lang;
export const isArabic = () => tr.lang === "ar";

/** A sentence in the page's language. */
export const t = (key: Key, vars: Record<string, unknown> = {}) => tr.t(key, vars);

/** A number as the page's language writes it (Arabic-Indic digits in Arabic). */
export const num = (n: number) => numbers().format(n);
// each made once: making one takes as long as writing a hundred numbers with it
const once = <T>(make: () => T) => {
  let made: { lang: string; it: T } | undefined;
  return () => (made?.lang === tr.lang ? made : (made = { lang: tr.lang, it: make() })).it;
};
const numbers = once(() => new Intl.NumberFormat(tr.lang));
const days = once(() => new Intl.DateTimeFormat(tr.lang, { day: "numeric", month: "long" }));

/** A day (YYYY-MM-DD) as the page's language says it. */
export function date(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return days().format(new Date(y, m - 1, d));
}

/** Today, as a heading: "Tuesday 1 December". */
export const todayLong = () =>
  new Intl.DateTimeFormat(tr.lang, { weekday: "long", day: "numeric", month: "long" }).format(new Date());

/** A sura's name as the page's language says it: Arabic in Arabic, transliterated otherwise. */
export const suraName = (sura: { name: string; tname: string }) => (isArabic() ? sura.name : sura.tname);

/** Switch the page's language: its catalog and <html lang dir>. */
export function setUiLang(lang: string, catalog: Translations | null) {
  tr = new Translator(lang, UI_SOURCE, catalog);
  document.documentElement.lang = lang;
  document.documentElement.dir = isRtlLang(lang) ? "rtl" : "ltr";
}

/** The page's language at start: the reader's choice, else Arabic. Fills the static words of the page. */
export function startLanguage(): void {
  let chosen: string | null = null;
  try {
    chosen = localStorage.getItem(KEY);
  } catch {
    // storage blocked: the default
  }
  const lang = chosen && LANGUAGES.includes(chosen) ? chosen : LANGUAGES[0];
  const catalog = CATALOGS[lang];
  setUiLang(lang, catalog ? translations(parsePo(catalog)) : null);
  // static words: data-t (text), data-t-label (aria-label), data-t-title (title)
  for (const el of document.querySelectorAll<HTMLElement>("[data-t]"))
    el.textContent = t(el.dataset.t as Key);
  for (const el of document.querySelectorAll<HTMLElement>("[data-t-label]"))
    el.setAttribute("aria-label", t(el.dataset.tLabel as Key));
  for (const el of document.querySelectorAll<HTMLElement>("[data-t-title]"))
    el.title = t(el.dataset.tTitle as Key);
  document.title = t("appName");
}

/** The other language, for the switch in the bar; choosing it reloads the page in it. */
export function switchLanguage(): void {
  const next = LANGUAGES.find((lang) => lang !== tr.lang) ?? LANGUAGES[0];
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // storage blocked: can't be kept
  }
  location.reload();
}
