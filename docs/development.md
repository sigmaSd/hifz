# Developing hifz

How to run it from the source, how it's put together, and where its data comes from. For packaging and
releases see [packaging.md](packaging.md); for translations, [translating.md](translating.md).

## Run it from the source

Needs Node 24+, [Vite+](https://viteplus.dev) (`vp`), and Claude Code signed in (or Codex, or opencode on PATH).
The first time, fetch the riwayat's texts and fonts (about 1.9 MB) and the models that listen to a recitation
(about 40 MB; without them, no Recite and no search by voice), all checked against pinned checksums:

```bash
vp install
node tools/fetch-mushaf.ts
node tools/fetch-tilawa.ts
```

```bash
pnpm start      # builds, then serves on 127.0.0.1:8787
```

Open the address it prints, once per browser: it ends with `?token=…`, which sets a cookie. After that
`http://127.0.0.1:8787/` is enough. `pnpm serve` starts it again without building; `--port` picks another port.
`pnpm desktop` runs the desktop app from the checkout instead; `vp run dist` builds its packages
([packaging.md](packaging.md)).

It keeps itself current: a change to `local/config.json` or to the Quran data starts the companion afresh
(its agents and tools), and a change to the server's code restarts it.

It runs on your computer only: the companion is an agent running here on your subscription, so the server
listens on 127.0.0.1, answers only to its own address, and only to a browser that opened the printed address
(src/server/site.ts); in the desktop app, only to its own window. Its state is in `local/` (the token, the
saved chats, the agents' empty working folder).

## The riwayat

The mushaf is Qalun 'an Nafi' or Hafs 'an Asim, chosen in the settings menu (⚙): the config's `"riwaya"`
(`local/config.json`, or `config.json` in the app's data folder; none is Qalun). Each riwaya is data in
`src/riwayat.ts`, its text and font the Complex's package for it; the desktop app fetches a riwaya's the first
time it's chosen, the Android app carries both. The companion's tools read the riwaya chosen, and it starts
afresh when it changes.

Verse numbers are each riwaya's own (Qalun the Madinan count, 6,214 verses; Hafs the Kufan, 6,236), so
everything that keeps a verse keeps its riwaya: the study, the page read and the view (Qalun's under the
names they had before, Hafs's with `.hafs` after them), the chats (about `hifz` or `hifz.hafs`: a chat's quotes
are checked against its own riwaya), the reciters (each one a riwaya's) and their timings.

## The recitations

"استماع" (listen) opens the player: a known reciter in the riwaya read (in Qalun 'an Nafi': Mahmoud Khalil
al-Husary, Ali al-Hudhaifi, or ad-Dokali Muhammad al-Alim; in Hafs 'an Asim: al-Husary, Muhammad Siddiq
al-Minshawi, Abdul Basit Abdus Samad or Mishary al-Afasy), from the selected verse or the page's first, verse
after verse. The verse being read is underlined in the mushaf, the page turns as it goes, and it can repeat one
verse, each verse three times, the page or the sura. It goes on sura after sura, or stops where it's told to: the
end of the page, the sura or the juz', a verse tapped, or after some minutes. Turning to another page while
listening doesn't stop it: the verse's name becomes a button back to it. The next page slides in as a swipe brings it
(`app/ui/turn.ts`), and at full size the page scrolls line by line through a verse longer than the screen,
slowly enough to read on (`app/ui/glide.ts`). The verse timings come from [mp3quran.net](https://www.mp3quran.net) (the only source found
with Qalun recordings timed in its own numbering) and are checked against the riwaya's mushaf, sura by sura
(al-Hudhaifi's and ash-Shuraim's Hafs recordings are timed with a verse missing: refused): `pnpm recitations`
writes them to `app/ui/public/recitations/`, committed and carried by the apps, so that Play needn't wait for them
(they're 114 requests a reciter). The audio streams from mp3quran's CDN when played, which is the one outside
address the page may reach. mp3quran: "we allow any visitor or developer to copy any material or use any
link".

## Reciting

"قراءة" (recite) follows the reader's own voice: the verse being recited is underlined, the page turns as they come to
its end, and with the text hidden each verse shows once it's recited.

The device listens by itself: [Tilawa](https://github.com/yazinsai/tilawa) (`app/ui/tilawa.ts`, its engine in a
worker) hears the sounds of the recitation and finds each word, and tells those left out, changed or added, which are
marked on the page (a CSS highlight: nothing on it moves) and counted in the row. A jump over verses it only follows:
`src/trail.ts` tells the verses skipped, from the places and their times. A place far from the last one is followed only once
12 words in a row are heard there (`src/steady.ts`): the basmala before a sura is easily taken for the one in 27:30, and الم
said twice for the next sura's, and the page went there. Going back and reciting a place right takes its
marks away, in the same recitation or after a pause (`src/marks.ts`). The page turns once its last
word is said, inside a verse too where Qalun's print runs one over the page's end (4:44, 20:86, 24:36, 24:42), and the voice pauses (`src/pause.ts`): the word is recognized 1.6 s before it ends as a rule. A mistake is also heard, a knock on wood
(`app/ui/knock.ts`, off in the settings). What Tilawa ends `uncertain` (something was heard there, too unclear to tell) gets a
dotted line and is counted apart, as words to check, with no knock (off in the settings too: `app/ui/switch.ts`); the ones told
before the first word heard, or before any place is known, are left out. Of the words changed or added in Qalun by cutting recordings, 75 of 96 are
marked as mistakes and 16 more as words to check; as a phone would hear them (quiet, a noise, a room), 70 and 17. In right
recitations: 9 words to check in 44 minutes of Qalun, none in 13 of Hafs (2026-12-31). The numbers below are the mistakes' alone. Its telemetry is off, and nothing leaves the device. Measured on 48 verses of sura 78 by four reciters (2026-12-27), with
mistakes made by cutting their recordings: words left out, 95 of 96 found; changed for another, 59 of 96; added, 46 of
48; none told where there was none, nor in 68 right recitations with stops, words and verses repeated. A mistake is told as
soon as the next word is heard, 2.4 s after it as a rule (Tilawa's own way, two verses later for a word left out, took 8 to
10 s), and its mark goes when the reader puts it right. The browser makes the microphone's
sound 16 kHz: Tilawa's own conversion, in JavaScript, took more time than its models. It loads in 8 s on a Redmi 14C:
behind the page, once it's drawn, so the microphone needn't wait; it's let go when the app has been out of sight for 5 minutes.
A session's memory grows by 2 MB a minute: every 20 minutes, in a pause between two verses, another takes over.
Not measured: learners' own voices, children's, or fast recitation, which Tilawa doesn't support yet.

The place picker's microphone uses the same model, told nothing of the place: 52 verses recited from their start by
three reciters (suras 78, and 55 and 67 from a recording in Qalun) were all found, in 3 to 4 s as a rule, 10 s at most where a verse is a refrain. Until
then it lists the verses that fit (`src/fitting.ts`: Tilawa names three at most, Hifz finds the others with those words).

Tilawa knows Hafs. In Qalun, each word it names is taken to Qalun's own (`src/words.ts`: the two texts laid side by
side when the page's data is built, 77,426 words in pairs, 5 places where one has a word more), so places and mistakes are in
Qalun's verses. Only the words are judged, not Qalun's rules. Where Qalun says a word otherwise (469 words), only leaving it
out is told: said Hafs's way it isn't marked; of 22 short ones whose hamza Qalun eases (أن، إذ) nothing is told. Measured
(2026-12-27): an hour of three reciters in Qalun, 318 verses all followed, one word marked wrongly; with mistakes made by cutting them, words left out,
64 of 64 found; changed, 51 of 64; added, 24 of 32 (with Tilawa 3.1.0, 2026-12-29); by a made-up voice, the differing
words said Qalun's way, none marked, and the plural mim said long and wahwa, 1 mark in 499 passages. Of 53 verses searched for by voice, 50 found.

A recitation is never sent off the device: in a build without Tilawa's models there's no Recite, and no microphone in the
search.

## Dictation

In the desktop app and from the source, the chat has a microphone: speak a question in Arabic or English, and
it's written into the box for you to check and send. It runs on this computer (transcribe.cpp, the engine of
the Handy app, through acp-chat; the desktop app carries it): nothing leaves it.

It needs one model, 1.40 GB. The first time, the microphone offers to download it (it says how big, shows
the progress, and checks the file against its known sha256), into the same folder on every system:
`~/.local/share/acp-chat/models` (on Windows, `.local\share\acp-chat\models` in your user folder), shared
with acp-chat's other apps. Or download it yourself:

```bash
mkdir -p ~/.local/share/acp-chat/models && cd ~/.local/share/acp-chat/models
curl -LO https://huggingface.co/handy-computer/cohere-transcribe-2.0-gguf/resolve/main/cohere-transcribe-2.0-Q4_K_M.gguf   # 1.40 GB
```

It also needs ffmpeg, which turns the recording into what the engine reads (`sudo dnf install ffmpeg`,
`sudo apt install ffmpeg`, `brew install ffmpeg`, `winget install ffmpeg`).

The model is Cohere Transcribe 2: about half a second for a sentence on an iGPU, and fewer errors than
Whisper in both languages (9.2% and 3.3% of words, against 14.9% and 4.0% for Whisper Large v3, on the FLEURS
test in Handy's model catalog). Next to the microphone: **العربية** or **English** tells it the language;
**Auto** lets it tell by itself, which it did right on every Arabic and English recording tried. It can't be
held to those two, though: on Auto it could take an accent for one of its 12 other languages, where picking
the language fixes it. A model of your own instead: name it as `"speech"` in the config (`local/config.json`,
or `config.json` in the desktop app's data folder); hifz then uses it when it's there, and doesn't offer the
download. On Auto it gets no language either, so it should be one that detects it.

## The classical library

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

**The books' own spelling.** The index keeps only a normalized copy, for searching: no vowel marks, ى written
ي, the hamzas left out, ة as ه (الي for إلى). The same passages, as the books write them, are in
[Maktabati/shamela-vectors](https://huggingface.co/datasets/Maktabati/shamela-vectors): the setup offers them
as an option (ticked for a new library, a link under every page for one that's already there). Of that
dataset's 96 Parquet files only two columns are fetched, each passage's id and text (5.7 GB of 43: the rest is
embedding vectors), with HTTP ranges (hyparquet). Each passage is matched to the local one with the same id and
kept only when their letters agree, then stored zstd-compressed in `original.db` beside the index, about 9 GB
(src/library-original.ts, in a process of its own: app/shamela-original.ts). A page shows the books' own
spelling when all its passages have it; search and the companion keep the index's text.

Or by hand, into a folder of your own:

```bash
# the index: 6.4 GB to download, 23 GB unpacked
huggingface-cli download Maktabati/shamela-bm25 --repo-type dataset --local-dir ~/dev/shamela
cat ~/dev/shamela/bm25_shamela.db.zst.* | zstd -d -o ~/dev/shamela/bm25_shamela.db
# its lookup table (a few minutes)
node tools/build-shamela-meta.ts ~/dev/shamela
```

Then name the folder in the config, `{ "shamela": "/home/you/dev/shamela" }`: `config.json` in the desktop
app's data folder (`~/.config/Hifz` on Linux, `%APPDATA%\Hifz` on Windows, `~/Library/Application Support/Hifz` on macOS), or `local/config.json` from the source. The companion picks it up at once.
Quotes from the books are checked against what the tools returned, like the Quran's.

The books' rights are their own: the index's card says CC BY-SA 4.0, but it can't grant more than the
editions it was made from, and many are modern printed editions. So hifz uses the library where you have it,
and doesn't redistribute it: the setup downloads it from the dataset when you ask, for your own use.

## How it works

| Where | What |
| --- | --- |
| `src/riwayat.ts` | The riwayat, as data: each one's package from the Complex, its verse count, its juz' starts, its reciters, what the companion is told of it. Another riwaya is another entry |
| `data/kfgqpc/` | The mushafs: the King Fahd Complex's package for each riwaya, 3.0 (`qalun-3.0.zip`, `hafs-3.0.zip`, from its site, checked against the SHA-256 its download page gives): its font, and a Word file with the whole text laid out page by page, line by line, as its Madinah mushaf is printed. Fetched by `tools/fetch-mushaf.ts` (not committed: the Complex reserves its rights and grants free use; `tools/fetch-qalun.ts`, the name F-Droid's recipe runs, does the same) |
| `data/tanzil/` | [Tanzil](https://tanzil.net)'s Hafs text and metadata (CC BY 3.0): the sura names, the Hafs juz' starts, a reference to compare the texts against, and the words in today's spelling, for the search (`src/today.ts` gives each riwaya's verses theirs) |
| `data/tilawa/` | [Tilawa](https://github.com/yazinsai/tilawa)'s two models (MIT; they know Hafs, the other riwayat go through `src/words.ts`), fetched by `tools/fetch-tilawa.ts` against the checksums in its package. Its reference is Tanzil's text (CC BY 3.0) |
| `tools/build-ort.sh` | Builds ONNX Runtime's WebAssembly (MIT), which runs those models, from source into `data/ort/`, for the Android app (docs/packaging.md). Without it, npm's is used |
| `tools/build-data.ts` | Turns them into `app/ui/public/quran/<riwaya>.json` and puts each font beside it, `fonts/<riwaya>.ttf` (generated); and puts what Tilawa needs in `app/ui/public/tilawa/` |
| `src/quran.ts` | Pages, references, search (today's spelling or the mushaf's, diacritics ignored), similar verses (shared word pairs and the longest common phrase) |
| `src/likeness.ts` | How alike two words are, letter by letter |
| `src/fitting.ts` | The verses a recitation could be, while Tilawa isn't sure of the place yet |
| `src/trail.ts` | The verses skipped in a recitation Tilawa hears |
| `src/marks.ts` | The mistakes of a recitation: which are the reader's, and when each one goes |
| `src/companion.ts` | The companion's instructions and tools, on the verified text |
| `src/quotes.ts` | Checks the Arabic in its answers against the verified text |
| `src/study.ts` | The review schedule and the mistakes (the page keeps them, `app/ui/study.ts`) |
| `src/shamela.ts`, `app/shamela-tools.ts` | The classical library's tools (search, read, find books, categories), when it's configured |
| `src/server/setup.ts` | What the agent gets: instructions, tool servers (and the library's, from the config) |
| `src/server/hifz.ts` | The server: the page, the companion's routes, the library's, behind `src/server/site.ts` |
| `src/server/chats.ts` | Each chat answered in its own riwaya, whatever the reader shows |
| `src/data.ts` | Fetches the mushaf (checksums), builds `quran.json`, fetches the recitations' timings |
| `shell/electron/` | The desktop app: the window (our own title bar), the server in its main process, the agents' adapters run on the user's own `claude` / `codex` (acp-chat's `adapter` option), updates, packaging (`builder.yml`) |
| `tools/eval.ts`, `eval/` | Test questions for the companion, and the script that scores its answers |
| `app/chat-tools.ts` | Serves those tools to the agent (MCP), which starts it as its own process |
| `app/serve.ts` | The server from the checkout, in a browser: its state in `local/` |
| `src/server/site.ts` | Who may use it: own address, token cookie, same-origin posts; the page's files |
| `app/ui/` | The page: the reader, and acp-chat's `<acp-chat>` panel wired to it (`main.ts`) |
| `app/ui/fit.ts`, `app/ui/kashida.ts` | How the page is set as in print: its size, and each line squeezed, widened or drawn out to the column |

The two tools that act on the reader, `open_verse` and `set_test_mode`, only check their input and say what
they did; the page follows each finished call (the panel's `tool` events) and turns the page or hides the text.

Checks: `vp lint`, `vp test`. Releases: [packaging.md](packaging.md), with hand-written notes in
`docs/releases/`. The companion's answers: `node tools/eval.ts` asks it the questions of
`eval/questions.json` (`--agent opencode --model opencode-go/deepseek-v4.1-flash` for another model) and scores
the tools it called and the quotes it wrote; the answers go to `local/eval/`. The companion's lockdown is acp-chat's: check it after updating an agent with
acp-chat's `node tools/probe.ts --root <this folder>`.

Quran text: riwayat of Qalun 'an Nafi' and Hafs 'an Asim, King Fahd Glorious Quran Printing Complex (Qalun and Hafs packages 3.0: fonts, and texts with their printed lines). Sura names: Tanzil Quran Text, Copyright (C) 2007-2025 Tanzil Project, CC BY 3.0, https://tanzil.net
