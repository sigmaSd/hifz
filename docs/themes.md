# Mushaf styles

The palette button in the bar chooses how the mushaf page looks. Hifz has two built-in styles:

- **Plain** shows the text on the app's background, with no frame.
- **Tunisian mushaf** looks like a mushaf printed in Tunisia. The page is white, with the juz' and the sura
  above it. The verses sit inside a braided gold and black frame, each sura's title has a smaller frame, and
  the page number is underneath.

Hifz remembers your choice in this browser or window. The text is the same in every style: a style changes
only how the page looks.

## Your own style

A style is a CSS file. Put it in the styles folder and it appears in the palette menu under its file name:
`Green.css` appears as **Green**.

| Where you run Hifz | The styles folder |
| --- | --- |
| The desktop app | `themes` in its data folder: `~/.config/Hifz/themes` on Linux, `%APPDATA%\Hifz\themes` on Windows, `~/Library/Application Support/Hifz/themes` on macOS. The menu has a button that opens it. |
| From the source (`pnpm start`) | `local/themes` in the checkout. The menu shows the path. |

The quickest start is to copy the built-in one, [`app/ui/public/themes/tunisian.css`](../app/ui/public/themes/tunisian.css),
with its two frame pictures, into the folder and change it. A picture or a font next to your CSS file is
loaded by its file name, for example `url("frame.svg")`. Hifz loads only its own files, so a picture or font
on the web is not loaded.

Hifz reloads your style each time you come back to its window. Edit the CSS, switch to Hifz, and the page
shows the change.

## What a style can dress

Your CSS is loaded after Hifz's own stylesheet, so your rules take precedence over Hifz's rules of equal
weight. A page is laid out like a printed one:

```html
<div class="mushaf">                                   <!-- the reader: right to left, Arabic -->
  <article class="page" data-page="100" data-juz="5" data-sura="4">
    <header class="page-head">                         <!-- hidden in Plain -->
      <span class="page-juz">الجزء الخامس</span>       <!-- on the right -->
      <span class="page-sura">سورة النساء</span>        <!-- on the left -->
    </header>
    <div class="page-body">                            <!-- the frame goes here -->
      <div class="sura-head"><span class="sura-name">سورة …</span><small>…</small></div>   <!-- a sura's start -->
      <div class="basmala">…</div>
      <div class="line">                               <!-- a printed line: 15 a page -->
        <span class="v">…</span>                       <!-- a verse's words on this line -->
        <span class="v">… <span class="num"> ۝١٣٥</span></span>  <!-- …its last ones, and its number -->
      </div>
    </div>
    <footer class="page-foot">١٠٠</footer>
  </article>
</div>
```

| What | Where to style it |
| --- | --- |
| The verse the reader tapped | `.v.selected` |
| A verse being recited | `.v.playing` |
| A verse the companion opened | `.v.focus` |
| A verse marked as a mistake | `.v.slip .num` |
| Text hidden for a test | `.cover` |
| The style that's chosen | `<html data-theme="…">`: `plain`, `tunisian`, or `user` for one of yours |

These colours, set on `.mushaf`, recolour the marks above: `--accent` (selected, recited), `--accent-soft`
(selected), `--mark` (opened), `--hidden` (hidden text), `--danger` (mistakes). `--ar` is the Arabic font.
To follow the system's dark mode, put the dark colours in `@media (prefers-color-scheme: dark) { … }`.

The page has the mushaf's printed lines: 15 to a page (8 on the first two), each ending on the same word as
the King Fahd Complex's Qalun print. A sura's title and the basmala take a line each. A verse that runs over
lines has one `.v` on each line, all with the same `data-i`. To reach both edges, as the print does, a line
has some of its joins drawn longer (kashida): each is a `<span class="kashida">ـ</span>` of its own, on the
screen only.

Keep the verses' own boxes free of padding, borders and margins (`.v`, `.num`, `.cover`). The text should
lie the same way whether a verse is selected, recited or hidden: memorizers remember where a verse sits on
the page.

Size things in `px` as if the page were shown at full size. When the page is fitted to the window (the
default, chosen in the same menu), Hifz scales only the words, with CSS `zoom`: the head's and foot's text,
the sura titles, the basmala and the verses. Your frames, borders, padding and margins keep their size. Each
printed line stays one line, `--line-width` wide (22em, in the text's size: the lines of the Complex's
fullest pages fit it), so the page grows with its text until it's as tall or as wide as the window allows. A fitted
`.page` is also as tall as the window allows, and `.page-body` stretches to its foot, so a frame on
`.page-body` stays in the same place from page to page. Its 15 rows are all as tall as each other, as in
print: a `.sura-head` takes one row, a line's height, whatever your style gives it, so keep its frame thin
enough to leave the sura's name room when `.fitted` (the Tunisian one is 7px there). Hifz measures the page again whenever your style
is loaded. On a screen too narrow for the printed lines at full size (a phone), they flow as one text.

A small example:

```css
/* Green.css: a pale green page with a double border */
.page {
  background: #f3f8f1;
  padding: 12px;
}
.page-head {
  display: flex;
  justify-content: space-between;
  font-size: 18px;
}
.page-body {
  border: 4px double #2f6b3a;
  padding: 8px 18px;
}
.num {
  color: #2f6b3a;
}
```

## Adding a built-in style

Put its CSS and pictures in `app/ui/public/themes/` and add it to `BUILT_IN` in `app/ui/themes.ts`. Its name
goes in `app/ui/strings.ts`, with its translations (`node tools/i18n.ts`, then `locales/app/ar.po`). Draw any
ornaments yourself: no frame cut from a scanned mushaf, whose rights belong to its printer.
