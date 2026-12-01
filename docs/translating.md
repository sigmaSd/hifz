# Translating Hifz

Hifz speaks Arabic (its own language) and English. Adding a language takes no programming: you translate
short sentences in a `.po` file, the standard format of translation tools.

There is one file per language: `locales/app/<code>.po`, about 80 short sentences (buttons, labels, the study
panel). `<code>` is the language's code: `fr` French, `tr` Turkish, `ur` Urdu…

## The easy way: Poedit

1. Install [Poedit](https://poedit.net) (free, Windows, macOS, Linux).
2. Take the template: [`locales/app/hifz.pot`](../locales/app/hifz.pot).
3. In Poedit: **Create new translation**, open the template, choose your language.
4. Translate. Poedit shows each English sentence and saves the `.po` file.
5. Send the file, or add it to `locales/app/`.

To improve an existing language (Arabic), open its `.po` file in Poedit instead of the template.

## What to keep as it is

- **Words in braces**, like `{n}`, `{page}` or `{ref}`, are filled in by the app (a number, a page, a verse
  like 2:255). Keep them, in the place your sentence needs them. The note above an entry says what it is.
- **Plurals**: some entries have a form per count. Arabic has six (none, one, two, a few, many, other); Poedit
  shows one box per form. A form may leave out `{n}` when the word says the number ("آيتان").
- No `<`, `>` or `"` in the sentences (use your language's quotation marks). A sentence with one of them is
  ignored and shown in English.
- The Quran text, sura names and verse numbers aren't in these files: they come from the mushaf's data.

## For maintainers

The English is in `app/ui/strings.ts`, with notes for translators. The key is each entry's `msgctxt`, so
changing the English keeps the translation, marked fuzzy (shown in English until a translator confirms it).

- `node tools/i18n.ts` writes the template from the English and merges it into every `.po`.
- `node tools/i18n.ts --new fr` starts a language. To offer it in the page, add it to `LANGUAGES` and
  `CATALOGS` in `app/ui/i18n.ts`.
- `vp test` fails when the template is out of date, or when Arabic misses an entry or a `{name}`.
