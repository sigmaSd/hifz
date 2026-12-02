# Hifz

A Quran reader for memorizing, with an AI study companion beside it. The mushaf is the riwaya of
**Qalun 'an Nafi'** (the reading of Tunisia and Libya), in the King Fahd Complex's text and font, with its
Madinan verse count (6,214 verses) and its 604 pages. Its interface is in Arabic (English is one click away);
other languages are `.po` files anyone can translate ([docs/translating.md](docs/translating.md)).

- **Mushaf reader**: the Madani mushaf page by page (604 pages), sura and juz navigation, verses you tap to
  select. Arrow keys turn pages (← is the next page, as in a right-to-left book).
- **Test modes**: *First word* shows only each verse's first word, *Hidden* hides everything; tap a verse to
  reveal it.
- **Companion**: Claude, Codex or opencode, on your own subscription (no API key), through
  [acp-chat](https://sigmasd.github.io/acp-chat/). Ask about the selected verse, its meaning word by word, verses that look like it
  (mutashabihat) and how to tell them apart, or ask it to test you. It drives the reader itself: it opens
  verses, reads pages, searches, finds similar verses and switches the test modes. Verse references in its
  answers (2:255) open the verse in the mushaf, and each message tells it which page and verse you're on.
  Chats are saved: the last one comes back when you return, the others are under History.

- **Every quote checked**: each Arabic passage in the companion's answers is compared with the verified text,
  letter for letter. A verified one gets its reference (✓ 2:255); the verse's words written differently, or
  vocalized text found nowhere, get a warning.
- **Study**: today's work (the next new page, the pages memorized this week, the older ones due for review),
  the page you're on (mark it memorized, say how a review went, its similar verses), and your mistakes: in a
  test, select the verse you got wrong and press Mistake. It's marked in the mushaf and its page comes back
  tomorrow. Kept in your browser.

The companion is told never to quote the Quran from memory, gets every verse from the verified text through
its tools, and its quotes are checked anyway. It can't hear you: a teacher still needs to check your recitation.

## Download

Hifz is a desktop app for Linux, Windows and macOS: get it from the
[releases](https://github.com/sigmaSd/hifz/releases/latest).

- **Linux**: the `.AppImage` (it updates itself), or the `.deb` / `.rpm`. The `.deb` and `.rpm` say when a
  new version is out, and you download it.
- **Windows**: `Hifz-<version>-setup.exe`. It isn't signed: when Windows warns, choose *More info → Run anyway*.
- **macOS**: the `.dmg`. It isn't signed either: the first time, right-click the app and choose *Open*.

The first launch downloads the mushaf (2.9 MB, checked against pinned checksums): the King Fahd Complex's
text and font aren't in the installer, as they aren't in this repository.

**The companion** runs on your own subscription, through the agent's own program on your computer. Install
one and sign in once, as you would to use it in a terminal:
[Claude Code](https://github.com/anthropics/claude-code) (`claude`),
[Codex](https://github.com/openai/codex) (`codex`) or [opencode](https://opencode.ai) (`opencode`). Hifz
brings the small adapters that connect them (no Node needed) and finds the program where its installer put
it. Without one, the chat says what to install.

Hifz's own files (the mushaf, your chats, `config.json`) are in its data folder: `~/.config/Hifz` on Linux,
`%APPDATA%\Hifz` on Windows, `~/Library/Application Support/Hifz` on macOS. Your study progress is kept in
the window, like a browser's.

## Run it from the source

Needs Node 24+, [Vite+](https://viteplus.dev) (`vp`), and Claude Code signed in (or Codex, or opencode on PATH).
The first time, fetch the Qalun text and font (about 2.9 MB, checked against pinned checksums):

```bash
node tools/fetch-qalun.ts
```

```bash
vp install
pnpm start      # builds, then serves on 127.0.0.1:8787
```

Open the address it prints, once per browser: it ends with `?token=…`, which sets a cookie. After that
`http://127.0.0.1:8787/` is enough. `pnpm serve` starts it again without building; `--port` picks another port.
`pnpm desktop` runs the desktop app from the checkout instead; `vp run dist` builds its packages
([docs/packaging.md](docs/packaging.md)).

It keeps itself current: a change to `local/config.json` or to the Quran data starts the companion afresh
(its agents and tools), and a change to the server's code restarts it.

It runs on your computer only: the companion is an agent running here on your subscription, so the server
listens on 127.0.0.1, answers only to its own address, and only to a browser that opened the printed address
(src/server/site.ts); in the desktop app, only to its own window. Its state is in `local/` (the token, the
saved chats, the agents' empty working folder).

## Listening

"استماع" (listen) opens the player: a known reciter in Qalun 'an Nafi' (Mahmoud Khalil al-Husary, Ali
al-Hudhaifi, or ad-Dokali Muhammad al-Alim), from the selected verse or the page's first, verse after verse.
The verse being read is shown in the mushaf, the page turns as it goes, and it can repeat one verse or the
page. The verse timings come from [mp3quran.net](https://www.mp3quran.net) (the only source found with Qalun
recordings timed in its own numbering) and are checked against the mushaf: the desktop app fetches a reciter's the first time it plays them (`pnpm start`
fetches all three once, `pnpm recitations` again). The audio streams from mp3quran's CDN when played, which is the one outside
address the page may reach. mp3quran: "we allow any visitor or developer to copy any material or use any
link".

## Dictation (optional)

In the desktop app and from the source, the chat has a microphone: speak a question in Arabic or English, and
it's written into the box for you to check and send. It runs on this computer (transcribe.cpp, the engine of
the Handy app, through acp-chat; the desktop app carries it): nothing leaves it.

It needs two models, 1.58 GB together. The first time, the microphone offers to download them (it says how
big, shows the progress, and checks each file against its known sha256), into the same folder on every system:
`~/.local/share/acp-chat/models` (on Windows, `.local\share\acp-chat\models` in your user folder), shared
with acp-chat's other apps. Or download them yourself:

```bash
mkdir -p ~/.local/share/acp-chat/models && cd ~/.local/share/acp-chat/models
curl -LO https://huggingface.co/handy-computer/cohere-transcribe-arabic-07-2026-gguf/resolve/main/cohere-transcribe-arabic-07-2026-Q4_K_M.gguf   # 1.56 GB
curl -LO https://huggingface.co/handy-computer/lang-id-voxlingua107-ecapa-gguf/resolve/main/lang-id-voxlingua107-ecapa-Q8_0.gguf             # 27 MB
```

It also needs ffmpeg, which turns the recording into what the engine reads (`sudo dnf install ffmpeg`,
`sudo apt install ffmpeg`, `brew install ffmpeg`, `winget install ffmpeg`).

The first is Cohere Transcribe Arabic: about a second for a sentence on an iGPU, and fewer errors than Whisper
in both languages (11% and 1.3% of words, against 15.5% and 2%, in transcribe.cpp's catalog), but it must be
told which. Next to the microphone: **Auto**, where the second (a 27 MB language identifier) tells, or
**العربية** / **English**. A model of your own instead: name it as `"speech"` in the config
(`local/config.json`, or `config.json` in the desktop app's data folder); hifz then uses it when it's there,
and doesn't offer the download.

## The classical library (optional)

With it, the companion reads tafsir, qira'at and hadith commentaries before explaining a verse, and cites
them: each citation is a numbered link that opens the book at that page, the passage and the words quoted
highlighted. The library is yours to read too: its button in the bar (a book) shows it in the mushaf's place,
its shelves by category, books found by title or author, each read page by page as Shamela numbers them
(turned like the mushaf, the next page on the left), with a search in the book. The library is an offline copy of al-Maktaba al-Shamela, 8,589 books, through the
[Maktabati/shamela-bm25](https://huggingface.co/datasets/Maktabati/shamela-bm25) search index. It isn't part
of hifz and is never committed: each user fetches it.

Without it, the book button opens the library's setup: what it is, how big (6.9 GB to download, 25 GB once
set up, 32 GB free needed meanwhile), and where it goes (`~/Shamela`, or a folder you choose in the desktop
app). **Download** fetches the dataset's parts from a pinned revision, each checked against its sha256 and
resumed where it stopped, unpacks them, builds the lookup table, and names the folder in the config: the
shelves appear, and the companion reads the books (src/library-setup.ts).

Or by hand, into a folder of your own:

```bash
# the index: 6.4 GB to download, 23 GB unpacked
huggingface-cli download Maktabati/shamela-bm25 --repo-type dataset --local-dir ~/dev/shamela
cat ~/dev/shamela/bm25_shamela.db.zst.* | zstd -d -o ~/dev/shamela/bm25_shamela.db
# its lookup table (a few minutes)
node tools/build-shamela-meta.ts ~/dev/shamela
```

Then name the folder in the config, `{ "shamela": "/home/you/dev/shamela" }`: `config.json` in the desktop
app's data folder (above), or `local/config.json` from the source. The companion picks it up at once.
Quotes from the books are checked against what the tools returned, like the Quran's.

The books' rights are their own: the index's card says CC BY-SA 4.0, but it can't grant more than the
editions it was made from, and many are modern printed editions. So hifz uses the library where you have it,
and doesn't redistribute it: the setup downloads it from the dataset when you ask, for your own use.

## How it works

| Where | What |
| --- | --- |
| `data/kfgqpc/` | The mushaf: the King Fahd Complex's Qalun Uthmanic data (v10, 2021) and its Qalun font, fetched by `tools/fetch-qalun.ts` (not committed: the Complex reserves its rights and grants free use). Its own downloads are offline while its site is rebuilt, so they come from a GitHub mirror of that release, checked by checksum |
| `data/tanzil/` | [Tanzil](https://tanzil.net)'s Hafs text and metadata (CC BY 3.0): the sura names, and a reference to compare the Qalun text against |
| `tools/build-data.ts` | Turns them into `app/ui/public/quran/quran.json` and puts the font beside it (generated) |
| `src/quran.ts` | Pages, references, search (diacritics ignored), similar verses (shared word pairs and the longest common phrase) |
| `src/companion.ts` | The companion's instructions and tools, on the verified text |
| `src/quotes.ts` | Checks the Arabic in its answers against the verified text |
| `src/study.ts` | The review schedule and the mistakes (the page keeps them, `app/ui/study.ts`) |
| `src/shamela.ts`, `app/shamela-tools.ts` | The classical library's tools (search, read, find books, categories), when it's configured |
| `src/server/setup.ts` | What the agent gets: instructions, tool servers (and the library's, from the config) |
| `src/server/hifz.ts` | The server: the page, the companion's routes, the library's, behind `src/server/site.ts` |
| `src/data.ts` | Fetches the mushaf (checksums), builds `quran.json`, fetches the recitations' timings |
| `shell/electron/` | The desktop app: the window (our own title bar), the server in its main process, the agents' adapters run on the user's own `claude` / `codex` (acp-chat's `adapter` option), updates, packaging (`builder.yml`) |
| `tools/eval.ts`, `eval/` | Test questions for the companion, and the script that scores its answers |
| `app/chat-tools.ts` | Serves those tools to the agent (MCP), which starts it as its own process |
| `app/serve.ts` | The server from the checkout, in a browser: its state in `local/` |
| `src/server/site.ts` | Who may use it: own address, token cookie, same-origin posts; the page's files |
| `app/ui/` | The page: the reader, and acp-chat's `<acp-chat>` panel wired to it (`main.ts`) |

The two tools that act on the reader, `open_verse` and `set_test_mode`, only check their input and say what
they did; the page follows each finished call (the panel's `tool` events) and turns the page or hides the text.

Checks: `vp lint`, `vp test`. Releases: [docs/packaging.md](docs/packaging.md), with hand-written notes in
`docs/releases/`. The companion's answers: `node tools/eval.ts` asks it the questions of
`eval/questions.json` (`--agent opencode --model opencode-go/deepseek-v4.1-flash` for another model) and scores
the tools it called and the quotes it wrote; the answers go to `local/eval/`. The companion's lockdown is acp-chat's: check it after updating an agent with
acp-chat's `node tools/probe.ts --root <this folder>`.

Quran text: riwaya of Qalun 'an Nafi', King Fahd Glorious Quran Printing Complex (Qalun Uthmanic data v10 and font). Sura names: Tanzil Quran Text, Copyright (C) 2007-2025 Tanzil Project, CC BY 3.0, https://tanzil.net
