# Hifz

A Quran reader for memorizing, with an AI study companion beside it.

- **Mushaf reader**: the Madani mushaf page by page (604 pages), sura and juz navigation, verses you tap to
  select. Arrow keys turn pages (← is the next page, as in a right-to-left book).
- **Test modes**: *First word* shows only each verse's first word, *Hidden* hides everything; tap a verse to
  reveal it.
- **Companion**: Claude, Codex or opencode, on your own subscription (no API key), through
  acp-chat (`~/dev/acp-chat`, linked). Ask about the selected verse, its meaning word by word, verses that look like it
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

## Run it

Needs Node 24+, [Vite+](https://viteplus.dev) (`vp`), and Claude Code signed in (or Codex, or opencode on PATH).

```bash
vp install
pnpm start      # builds, then serves on 127.0.0.1:8787
```

Open the address it prints, once per browser: it ends with `?token=…`, which sets a cookie. After that
`http://127.0.0.1:8787/` is enough. `pnpm serve` starts it again without building; `--port` picks another port.

It runs on your computer only: the companion is an agent running here on your subscription, so the server
listens on 127.0.0.1, answers only to its own address, and only to a browser that opened the printed address
(src/server/site.ts). Its state is in `local/` (the token, the saved chats, the agents' empty working folder).

## How it works

| Where | What |
| --- | --- |
| `data/tanzil/` | The Quran text, verbatim from [Tanzil](https://tanzil.net) (Uthmani and Simple Clean, CC BY 3.0: not to be changed) and its page/juz metadata |
| `tools/build-data.ts` | Turns them into `app/ui/public/quran/quran.json` (generated) |
| `src/quran.ts` | Pages, references, search (diacritics ignored), similar verses (shared word pairs and the longest common phrase) |
| `src/companion.ts` | The companion's instructions and tools, on the verified text |
| `src/quotes.ts` | Checks the Arabic in its answers against the verified text |
| `src/study.ts` | The review schedule and the mistakes (the page keeps them, `app/ui/study.ts`) |
| `tools/eval.ts`, `eval/` | Test questions for the companion, and the script that scores its answers |
| `app/chat-tools.ts` | Serves those tools to the agent (MCP), which starts it as its own process |
| `app/serve.ts` | The local server: the page, and acp-chat's chat routes with the agents locked down to those tools |
| `src/server/site.ts` | Who may use it: own address, token cookie, same-origin posts; the page's files |
| `app/ui/` | The page: the reader, and acp-chat's `<acp-chat>` panel wired to it (`main.ts`) |

The two tools that act on the reader, `open_verse` and `set_test_mode`, only check their input and say what
they did; the page follows each finished call (the panel's `tool` events) and turns the page or hides the text.

Checks: `vp lint`, `vp test`. The companion's answers: `node tools/eval.ts` asks it the questions of
`eval/questions.json` (`--agent opencode --model opencode-go/deepseek-v4.1-flash` for another model) and scores
the tools it called and the quotes it wrote; the answers go to `local/eval/`. The companion's lockdown is acp-chat's: check it after updating an agent with
acp-chat's `node tools/probe.ts --root <this folder>`.

Quran text: Tanzil Quran Text, Copyright (C) 2007-2025 Tanzil Project, CC BY 3.0, https://tanzil.net
