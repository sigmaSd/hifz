# Hifz

A Quran reader for memorizing. Recite aloud and it marks your mistakes, on your device and offline. An AI companion
beside the page explains verses and tests you. The mushaf is the riwaya of **Qalun 'an Nafi'** or of
**Hafs 'an Asim**, in the King Fahd Complex's text, set as in a printed mushaf. Arabic interface, English one click
away.

**Download for Linux, Windows, macOS and Android: <https://github.com/sigmaSd/hifz/releases/latest>**

![The mushaf at Al-Baqara 2:236, and the companion explaining the middle prayer, its quote checked ✓ and its tafsir sources listed](docs/screenshots/companion.jpg)

## What it does

- **Recite, and see your mistakes**: the words you leave out, change or add turn red, and so do the verses you skip, with a
  knock at each. A word it isn't sure of gets a dotted line, to check. The mushaf follows your voice and turns the page, and with the text hidden each verse shows once
  you've recited it. It works in Qalun and in Hafs, offline: your voice never leaves the device. It judges the words,
  not the tajweed.
- **Read and memorize** the 604-page mushaf, by sura, page or juz, each page whole in the window. The arrow
  keys turn the pages, and Hifz opens where you left off.
- **Find a verse** by typing a few of its words, as you spell them today, or by reciting it: Hifz listens until only one verse fits
  (verses that begin alike stay on the list), and opens it. Your device listens by itself, offline.
- **Test yourself**: show only each verse's first word, or hide everything, and tap a verse to reveal it.
- **Study**: today's new page, the pages due for review, and your mistakes.
- **Listen** to al-Husary, al-Hudhaifi or ad-Dokali reciting in Qalun, or al-Husary, al-Minshawi, Abdul
  Basit or al-Afasy in Hafs, verse by verse, with a verse, a page or a sura on repeat.
- **Ask the companion** (Claude, Codex or opencode, on your own subscription, or a model running on your
  computer) for a verse's meaning, the verses that look like it, or a test. It never quotes the Quran from
  memory, and every quote is checked letter by letter.
- **Read the classical books**: 8,589 books of tafsir, hadith and qira'at. The companion cites them, and a
  citation opens the book at its page.
- **On your phone** (Android): the mushaf to swipe through, recitations kept for offline, and the companion and
  the books from your computer over Tailscale.
- **Dictate** your question in Arabic or English, on your own computer, or with llamatop's speech model on your
  main PC over Tailscale when it's on.

| | |
|---|---|
| ![First-word test mode: each verse's first word shown, the rest hidden](docs/screenshots/test.jpg) | ![The study panel: today's new page and what to review](docs/screenshots/study.jpg) |
| Test mode: the first word of each verse. | Study: today's page and the reviews. |
| ![The recitation player above the mushaf](docs/screenshots/listen.jpg) | ![A tafsir book open in the Library at the passage the companion cited](docs/screenshots/library.jpg) |
| Listen, verse by verse. | A citation opened in the Library. |
| ![Reciting on the phone with the text hidden: a word left out and a verse skipped are in red](docs/screenshots/phone-recite.jpg) | ![The mushaf on an Android phone, the page fitted to the screen](docs/screenshots/phone-mushaf.jpg) |
| Reciting from memory: a word left out and a verse skipped, in red. | On a phone. |

*Screenshots with sample data.*

## Getting started

1. **Install Hifz** from the [releases](https://github.com/sigmaSd/hifz/releases/latest): the `.AppImage`,
   `.deb` or `.rpm` on Linux, `-setup.exe` on Windows, `.dmg` on macOS. The installers aren't signed: on
   Windows choose *More info → Run anyway*; on macOS, right-click the app and choose *Open* the first time.
   On an Android phone (9 or later), the `.apk`; then type your computer's name in the companion.
2. **Install one agent and sign in**, as you would in a terminal:
   [Claude Code](https://github.com/anthropics/claude-code), [Codex](https://github.com/openai/codex) or
   [opencode](https://opencode.ai). Or run a model on your computer (llamatop, llama-server, Ollama or LM
   Studio), or with llamatop on another of your computers over Tailscale: Hifz finds it by itself and offers
   it as **Local model**.
3. **Open Hifz.** The first launch downloads the mushaf (1 MB), in Qalun 'an Nafi'; Hafs 'an Asim is in the
   settings (⚙).

The rest sets itself up when you first use it:
- the microphone downloads the speech model (1.4 GB) and needs ffmpeg;
- the book button downloads the library (6.9 GB).

## Good to know

- Your agent runs on your own subscription. Your voice and the books stay on your computer.
- Hifz can miss a mistake in your recitation, or mishear one, and doesn't check tajweed: a teacher still needs to.
- AppImage, Windows and macOS copies update themselves; a `.deb` or `.rpm` says when a new version is out.

## Develop

Node 24, pnpm and [Vite+](https://viteplus.dev) (`vp`):

```bash
vp install
```

```bash
node tools/fetch-mushaf.ts && node tools/fetch-tilawa.ts
```

```bash
pnpm desktop
```

`pnpm start` runs it in a browser instead; `vp test` and `vp lint` check it. How it's put together, its data
and the manual downloads: [docs/development.md](docs/development.md). Packages and releases:
[docs/packaging.md](docs/packaging.md). Translations: [docs/translating.md](docs/translating.md).

## Credits

Quran text and font: the riwayat of Qalun 'an Nafi' and Hafs 'an Asim, King Fahd Glorious Quran Printing
Complex (its Qalun and Hafs packages 3.0: the fonts, and the texts with their printed lines), fetched by each desktop copy, and carried in the
Android app. Sura names, and the text in today's spelling the search uses: [Tanzil](https://tanzil.net) (CC BY 3.0).
Recitations and their timings: [mp3quran.net](https://www.mp3quran.net). Listening to you:
[Tilawa](https://github.com/yazinsai/tilawa) (MIT) on ONNX Runtime (MIT). The library:
[Maktabati/shamela-bm25](https://huggingface.co/datasets/Maktabati/shamela-bm25), downloaded by each user.
Hifz is GPL-3.0-or-later.
