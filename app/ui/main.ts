// The page: loads the Quran text, then wires the top bar (sura, page, test mode), the reader
// (app/ui/reader.ts), the companion (acp-chat's <acp-chat> panel, served by app/serve.ts), the selected
// verse's actions, the phone tabs and the address (#p=12 for a page, #v=2:255 or #v=2:255-257 for verses,
// used by the verse links in the chat).
//
// The companion's tools run on the server; the two that act on the reader (open_verse, set_test_mode) only
// say what they did, and the page does it as each call finishes (the panel's "tool" events).

import "@fontsource/amiri-quran/400.css";
import "acp-chat/element";
import type { AcpChat, ToolEvent } from "acp-chat/element";
import { readerAction } from "../../src/companion.ts";
import { parseRef, Quran, type QuranData } from "../../src/quran.ts";
import { quoteChecker } from "../../src/quotes.ts";
import { MushafReader, rememberedPage } from "./reader.ts";
import { splitter } from "./splitter.ts";
import { StudyPanel } from "./study.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function start() {
  const res = await fetch("/quran/quran.json");
  if (!res.ok) throw new Error(`quran.json: ${res.status}`);
  const quran = new Quran((await res.json()) as QuranData);
  const reader = new MushafReader(quran, $("reader"), $("reader-pane"));
  splitter($("splitter"), document.querySelector<HTMLElement>(".split")!);
  // Today's pages, this page's reviews and similar verses, the mistakes (app/ui/study.ts)
  const study = new StudyPanel(quran, reader, $("study"), $<HTMLButtonElement>("study-open"));

  // Top bar
  const suraSel = $<HTMLSelectElement>("sura");
  quran.data.suras.forEach((s, i) =>
    suraSel.add(new Option(`${i + 1}. ${s.tname} — ${s.name}`, String(i + 1))),
  );
  suraSel.addEventListener("change", () => reader.goPage(quran.pageOf(Number(suraSel.value), 1)));
  const pageIn = $<HTMLInputElement>("page");
  pageIn.addEventListener("change", () => reader.goPage(Number(pageIn.value)));
  $("next").addEventListener("click", () => reader.goPage(reader.page + 1));
  $("prev").addEventListener("click", () => reader.goPage(reader.page - 1));
  const modeButtons = [...document.querySelectorAll<HTMLButtonElement>(".modes button")];
  for (const b of modeButtons) b.addEventListener("click", () => reader.setMode(b.dataset.mode as "show"));
  document.addEventListener("keydown", (e) => {
    // the first target: typing in the chat panel's box (inside its shadow DOM) shows here as the panel itself
    const t = e.composedPath()[0] as HTMLElement;
    if (t.closest?.("input, textarea, select")) return;
    if (e.key === "ArrowLeft") reader.goPage(reader.page + 1); // right-to-left book: the next page is on the left
    if (e.key === "ArrowRight") reader.goPage(reader.page - 1);
  });

  // Selected verse
  const selBar = $("selection");
  const selRef = () => {
    if (reader.selected === null) return "";
    const r = quran.ref(reader.selected);
    return `${r.sura}:${r.aya}`;
  };

  const juzOf = (page: number) => {
    const first = quran.page(page)[0].index;
    let j = 0;
    for (let k = 0; k < quran.data.juz.length; k++) if (quran.index(...quran.data.juz[k]) <= first) j = k + 1;
    return j;
  };

  reader.onChange(() => {
    pageIn.value = String(reader.page);
    $("juz").textContent = `· Juz ${juzOf(reader.page)}`;
    const first = quran.page(reader.page)[0];
    suraSel.value = String(first.sura);
    for (const b of modeButtons) b.setAttribute("aria-pressed", String(b.dataset.mode === reader.mode));
    selBar.hidden = reader.selected === null;
    $("sel-ref").textContent = selRef();
  });
  $("sel-close").addEventListener("click", () => reader.select(null));
  reader.onChange(() => study.pageChanged());
  $("sel-slip").addEventListener("click", () => {
    if (reader.selected === null) return;
    study.addSlip(reader.selected);
    $("sel-slip").textContent = "Noted";
    setTimeout(() => ($("sel-slip").textContent = "Mistake"), 1500);
  });

  const context = () => {
    const first = quran.page(reader.page)[0];
    const info = quran.data.suras[first.sura - 1];
    const sel = reader.selected === null ? "none" : selRef();
    return `[reader: page ${reader.page}, sura ${first.sura} ${info.tname}, selected ${sel}, test mode ${reader.mode}; ${study.summary()}]`;
  };

  const chat = $("companion") as unknown as AcpChat;
  // What the user is looking at, read by the agent before each message
  chat.context = context;
  // 2:255 and 2:255-257 in answers open the verses in the mushaf (the address, below)
  chat.refs = {
    pattern: /\b\d{1,3}:\d{1,3}(?:-\d{1,3})?\b/,
    link: (ref) => {
      const r = parseRef(ref);
      return r && quran.valid(r.sura, r.from)
        ? { href: `#v=${ref}`, title: `Open ${ref} in the mushaf` }
        : null;
    },
  };
  // The chat goes on from one visit to the next: the latest saved one is opened again (the History has the rest).
  const about = { key: "hifz", label: "Hifz" };
  chat.reopen(about.key).then((found) => {
    if (found) return;
    chat.start("", undefined, about);
    (chat.shadowRoot?.activeElement as HTMLElement | null)?.blur(); // start() focuses the box: the reader keeps the keys
  });
  // Maximised, the chat has the whole width: the mushaf and its handle make way (style.css, .chat-max)
  chat.addEventListener("maximize", (event) =>
    document.body.classList.toggle("chat-max", (event as CustomEvent<boolean>).detail),
  );
  // Every Arabic passage of a finished answer, checked against the verified text (src/quotes.ts)
  chat.check = quoteChecker(quran);
  const followed = new Set<string>();
  chat.addEventListener("tool", (event) => {
    const call = (event as CustomEvent<ToolEvent>).detail;
    if (call.status !== "completed" || followed.has(call.id)) return;
    const action = readerAction(call.title, call.output);
    if (!action) return;
    followed.add(call.id);
    if ("open" in action) reader.open(action.open.sura, action.open.from, action.open.to);
    else reader.setMode(action.mode);
  });

  const asks: Record<string, (ref: string) => string> = {
    meaning: (r) =>
      `Explain ${r} word by word, and how it connects to the verses around it, to help me memorize it.`,
    similar: (r) => `Which verses are similar to ${r}, and how do I tell them apart?`,
    test: (r) => `Test me from ${r}: hide the text and ask me how it continues.`,
  };
  for (const b of selBar.querySelectorAll<HTMLButtonElement>("[data-ask]"))
    b.addEventListener("click", () => {
      const ref = selRef();
      showTab("chat-pane");
      // "Ask…": the agent is told which verse is selected with the message
      if (b.dataset.ask === "ask") chat.focus();
      else chat.send(asks[b.dataset.ask ?? ""](ref));
    });

  // Phone tabs
  const tabs = [...document.querySelectorAll<HTMLButtonElement>(".tabs button")];
  const showTab = (id: string) => {
    if (id === "reader-pane") chat.maximized = false; // the mushaf can't be shown while it's hidden
    for (const t of tabs) t.setAttribute("aria-pressed", String(t.dataset.tab === id));
    for (const p of document.querySelectorAll(".split > .pane")) p.classList.toggle("active", p.id === id);
  };
  for (const t of tabs) t.addEventListener("click", () => showTab(t.dataset.tab ?? "reader-pane"));
  showTab("reader-pane");

  // Address: #p=12, #v=2:255-257
  const route = () => {
    const h = decodeURIComponent(location.hash.slice(1));
    const p = h.match(/^p=(\d+)$/);
    const v = h.startsWith("v=") ? parseRef(h.slice(2)) : null;
    if (p) reader.goPage(Number(p[1]));
    else if (v && quran.valid(v.sura, v.from)) {
      const last = quran.data.suras[v.sura - 1].ayas;
      reader.open(v.sura, v.from, Math.min(Math.max(v.to, v.from), last));
      showTab("reader-pane");
      // a verse opened from the chat: the mushaf comes back to show it
      chat.maximized = false;
    } else return false;
    history.replaceState(null, "", location.pathname);
    return true;
  };
  window.addEventListener("hashchange", route);
  if (!route()) reader.goPage(rememberedPage());
}

start().catch((e: unknown) => {
  console.error(e);
  $("reader").innerHTML = `<p class="muted center">The Quran text could not be loaded. Reload the page.</p>`;
});
