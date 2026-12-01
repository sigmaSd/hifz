# Hifz: what's next

Written 1 December 2026; phases 0, 1, 4 and 5 done the same day (on branch study-tools). Phases 2 and 3
wait for access to the Home PC.

Where things stood before: the reader works (pages, sura and juz, test modes covering the
text in place); the companion runs through acp-chat (Claude, Codex or opencode on your own subscriptions) on a
local server, with six tools on the verified Tanzil text, verse links, and saved chats. Nothing is committed
yet, here or in acp-chat.

The phases are in order: each one makes the next one safer or measurable.

## 0. Housekeeping (minutes): done

- First commit of hifz; commit acp-chat's four additions (`tool` events, `context`, `refs`, right-to-left).
- Delete the stray `hifz/hifz/` copy (a duplicate left by moving the folder).

## 1. Every quote checked (the main risk): done

Seen on 1 December: the tool returned 2:256 exactly, and Claude retyped it rather than copying it (the same
letters, but one character encoded differently). This time it was right; nothing guarantees the next time,
least of all with a small or local model. QAF found the same problem with verses and hadith.

- **acp-chat**: a `chat.check` hook the page supplies, run on each Arabic passage of a finished answer, with
  the tool answers of that answer at hand. Whatever it says is shown on the passage: verified, or a warning.
  Generic, so digest and QAF can use it too.
- **hifz**: the check itself. A passage is verified when, after Unicode normalization (NFC), it is a verse
  of the Tanzil text, or a run of whole words inside one, and it is marked with that verse's reference. Anything
  else Quran-like gets "not found in the verified text". Text taken from another tool's answer (Shamela, below)
  is checked against that answer.
- Tests: exact quotes, partial quotes, the encoding difference above, a changed letter, a dropped diacritic.

## 2. Sources for meaning: Shamela (from QAF)

Today the instructions say "name classical tafsir", so the model cites al-Tabari or Ibn Kathir from memory, the
very problem QAF fixed by reading the books. QAF's `shamela_mcp.py` (search, read, find_books,
list_categories) is an MCP server over stdio, which is what acp-chat's `toolServers` takes.

- **Optional**: hifz works fully without it. `app/serve.ts` adds it when it's configured.
- **Where the library lives** (23 GB, plus the 690 MB `meta.db` index), one of:
  - **On the Home PC, over SSH**: the tool server runs there (`ssh mrcool@… python3 shamela_mcp.py`), so nothing
    is copied, but it works only while that PC is on.
  - **Copied here**: about 24 GB of disk, and it works offline.
- Instructions: for meaning and tafsir, read the sources before explaining, cite title, author, volume and page,
  and give the scholars' different views. Quotes from them are checked as in phase 1.
- Default to the tafsir categories; other categories when asked.

To start: wake the Home PC (`~/dev/lab/qaf-inspect` there) and choose where the library lives.

## 3. Shared with QAF

- QAF's plan (its phase 2) wants Quran tools on Tanzil: hifz has them (`src/quran.ts`, `app/chat-tools.ts`:
  verses, pages, search, similar verses). QAF can run hifz's tool server as one more MCP server.
- If both keep using it, move the Quran data and tools into a small package of their own.

## 4. Measured, not guessed: done (DeepSeek needs `opencode auth login` on this PC)

- About 20 questions covering meaning, similar verses, "test me", planning and tajweed, in English and Arabic.
- A script that asks each one through acp-chat (Claude, and opencode with DeepSeek flash) and records which tools
  were called and how many quotes verified, so that a prompt or model change shows up as a number.
- The bad answers you find while using it go in.

## 5. The memorization itself: done but audio

The companion is a help; these are what a memorizer uses every day:

- **Review schedule**: new, recent and old portions by page, with the day's pages to recite.
- **Mistakes log**: where a test went wrong (a verse, a word), shown on the page and fed to review.
- **Similar verses per page**: the mutashabihat of the page you're on, from `find_similar_verses`, ready
  before you start.
- **Recitation audio** to listen and repeat, from a source whose licence allows it. Not done: it needs a
  source chosen (with its licence), and recordings fetched from the internet or kept locally.

## Not planned

- Embeddings and rerankers for the Quran: 6,236 verses search instantly by words and shared phrases. Meaning
  search ("verses about patience") would be an extra, later.
- Fine-tuning: not needed (sources come through tools; see QAF's notes).
- Judging recitation: the companion can't hear you, and a teacher stays needed.
