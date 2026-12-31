// The page: sets its language (app/ui/i18n.ts: Arabic unless the reader chose English), loads the Quran
// text of the riwaya read (app/ui/riwaya.ts) and its font, then wires the bar (the place picker, the page arrows, test mode, study, settings, language), the reader
// (app/ui/reader.ts), the companion (acp-chat's <acp-chat> panel, served by src/server/hifz.ts), the selected
// verse's actions, the phone tabs and the address (#p=12 for a page, #v=2:255 or #v=2:255-257 for verses,
// used by the verse links in the chat; #src=941116 for a passage of the classical library, with &q=<quote>
// to highlight, used by the chat's citations and its "✓ source" marks: the Library, app/ui/library.ts).
//
// The companion's tools run on the server; the two that act on the reader (open_verse, set_test_mode) only
// say what they did, and the page does it as each call finishes (the panel's "tool" events).

import "@fontsource/amiri-quran/400.css";
import type { AcpChat, ToolEvent } from "@sigmasd/acp-chat/element";
import { readerAction } from "../../src/companion.ts";
import { desktopPage } from "./desktop.ts";
import { PageFit } from "./fit.ts";
import { parseRef } from "../../src/quran.ts";
import { quoteChecker } from "../../src/quotes.ts";
import { chatKey, chatRiwaya } from "../../src/riwayat.ts";
import { Between } from "../../src/between.ts";
import { chooseRiwaya, currentRiwaya, loadQuran, mushafFont, otherMushafs, riwayaState } from "./riwaya.ts";
import { isArabic, num, startLanguage, switchLanguage, t } from "./i18n.ts";
import { fillIcons } from "./icons.ts";
import { whenIdle } from "./idle.ts";
import { PlacePicker } from "./picker.ts";
import { Library } from "./library.ts";
import { Player } from "./player.ts";
import { Reciter } from "./reciter.ts";
import { Knock } from "./knock.ts";
import { Switch } from "./switch.ts";
import { TilawaListener } from "./tilawa.ts";
import { androidShare, androidCompanion, androidState, androidWords } from "./android.ts";
import { PHONE, phone, settleSheet } from "./phone.ts";
import { MushafReader, rememberedPage } from "./reader.ts";
import { splitter } from "./splitter.ts";
import { StudyPanel } from "./study.ts";
import { Settings } from "./settings.ts";
import { VerseMenu } from "./verse-menu.ts";
import { keepView, savedView } from "./view.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function start() {
  startLanguage();
  fillIcons();
  $("lang-name").textContent = isArabic() ? "English" : "العربية";
  $("lang").addEventListener("click", switchLanguage);
  // the riwaya read (the server's config), its mushaf and its font fetched at once
  const [riwayat, android] = await Promise.all([riwayaState(), androidState()]);
  const riwaya = currentRiwaya(riwayat);
  document.documentElement.dataset.riwaya = riwaya.id; // for style.css: its font
  // the riwaya and the page's size, in the settings menu (app/ui/settings.ts)
  const settings = new Settings($<HTMLButtonElement>("settings"), $("settings-menu"), {
    current: riwaya,
    state: riwayat,
    choose: chooseRiwaya,
  });
  // the chat panel reads its hint and title when it's defined: in the page's language, so defined after
  $("companion").setAttribute("hint", t("chatHint"));
  $("companion").setAttribute("heading", t("companion"));
  void desktopPage($("notice"));
  // beside the mushaf, which doesn't wait for it to start loading
  const panel = import("@sigmasd/acp-chat/element").then(() => {
    // before it has listed its agents (it asks once it's defined, and the answer comes later): the "no agent" line
    if (android) ($("companion") as unknown as AcpChat).strings = androidWords(android);
  });
  // the mushaf's font, before its first page: drawn in another, its lines would break and be drawn out wrong
  // until it came (style.css swaps it in); fetched beside its text, waited for 3 s at most
  const font = Promise.race([
    mushafFont(riwaya).catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  const [quran] = await Promise.all([loadQuran(riwaya), font, panel]);
  const reader = new MushafReader(quran, $("reader"), $("reader-pane"));
  // the page fitted to the window, or at its full size, scrolled: chosen in the settings menu (app/ui/fit.ts)
  const fit = new PageFit(reader, $("reader-pane"), $("reader"));
  settings.pageFit = fit;
  splitter($("splitter"), document.querySelector<HTMLElement>(".split")!);
  // Today's pages, this page's reviews and similar verses, the mistakes (app/ui/study.ts)
  const study = new StudyPanel(quran, reader, $("study"), $<HTMLButtonElement>("study-open"));
  // The classical library's books, read in the mushaf's place (app/ui/library.ts)
  const library = new Library(
    $("library-pane"),
    $<HTMLButtonElement>("library-open"),
    {
      opened: () => {
        study.close();
        chat.maximized = false; // it's on the mushaf's side
        $("reader-pane").hidden = true;
        showTab("reader-pane");
      },
      closed: () => ($("reader-pane").hidden = false),
    },
    // the library's download, followed in the bar
    $<HTMLButtonElement>("library-progress"),
  );
  // the Study drawer is over the mushaf: shown, the mushaf comes back
  $("study-open").addEventListener("click", () => library.close());

  // a recitation, heard on this device only: one model for the search and for reciting along
  const tilawa = TilawaListener.of(reader.riwaya, quran.data);
  // a mistake is heard, unless it's turned off in the settings
  const knock = new Knock();
  // and so are the words it isn't sure of marked
  const doubts = new Switch("hifz-doubts");
  void tilawa.then((here) => {
    if (here) [settings.knock, settings.doubts] = [knock, doubts];
  });
  // The bar: the place (sura, page, juz) opens the picker; the arrows turn pages
  const picker = new PlacePicker(
    quran,
    $("picker"),
    $<HTMLButtonElement>("place"),
    {
      page: (page) => {
        library.close();
        reader.goPage(page);
      },
      verse: (sura, aya) => {
        library.close();
        reader.open(sura, aya, aya);
        showTab("reader-pane");
      },
    },
    () => quran.page(reader.page)[0].sura,
    tilawa,
    // the microphone is the search's: a voice being played isn't the reader's
    () => {
      player.pause();
      reciter.pause();
    },
  );
  // the bar's arrows are the mushaf's: from the library, they bring it back
  $("next").addEventListener("click", () => {
    library.close();
    reader.goPage(reader.page + 1, "left");
  });
  // Listening: a known reciter in the riwaya, verse by verse (app/ui/player.ts)
  // the phone keeps the app running while it recites, its screen off too (shell/android/main.ts)
  const reciting = (on: boolean) => {
    const body = JSON.stringify({ on });
    if (android) void fetch("/android/reciting", { method: "POST", body }).catch(() => {});
  };
  reciting(false); // whatever the page before this one was playing
  const player = new Player(quran, reader, $("player"), $<HTMLButtonElement>("listen"), reciting);
  reader.onChange(() => player.readerChanged());
  // Reciting: the mushaf follows the reader's voice (app/ui/reciter.ts). One of the two at a time
  const reciter = new Reciter(
    quran,
    reader,
    $("reciter"),
    $<HTMLButtonElement>("recite"),
    tilawa,
    knock,
    doubts,
    () => {
      library.close();
      showTab("reader-pane");
      player.close();
    },
  );
  reader.onChange(() => reciter.readerChanged());
  $("listen").addEventListener("click", () => reciter.close());
  $("prev").addEventListener("click", () => {
    library.close();
    reader.goPage(reader.page - 1, "left");
  });
  const modeButtons = [...document.querySelectorAll<HTMLButtonElement>(".modes button")];
  for (const b of modeButtons) b.addEventListener("click", () => reader.setMode(b.dataset.mode as "show"));
  document.addEventListener("keydown", (e) => {
    // the first target: typing in the chat panel's box (inside its shadow DOM) shows here as the panel itself
    const target = e.composedPath()[0] as HTMLElement;
    if (target.closest?.("input, textarea, select")) return;
    if (library.key(e)) return;
    if (e.key === "ArrowLeft") reader.goPage(reader.page + 1, "left"); // right-to-left book: the next page is on the left
    if (e.key === "ArrowRight") reader.goPage(reader.page - 1, "left");
  });

  // A verse held under the finger: copied, or shared with another app (the browser's own way, off Android)
  const verseMenu = new VerseMenu(
    quran,
    riwaya,
    $("reader"),
    android?.share ? androidShare : "share" in navigator ? (text) => navigator.share({ text }) : null,
  );
  reader.onChange(() => verseMenu.close());

  // Selected verse
  const selBar = $("selection");
  const selRef = () => {
    if (reader.selected === null) return "";
    const r = quran.ref(reader.selected);
    return `${r.sura}:${r.aya}`;
  };

  const suraNameOf = (sura: number) => {
    const info = quran.data.suras[sura - 1];
    return isArabic() ? info.name : info.tname;
  };

  reader.onChange(() => {
    const first = quran.page(reader.page)[0];
    $("place-name").textContent = suraNameOf(first.sura);
    $("place-sub").textContent = t("pageJuz", { page: num(reader.page), juz: num(quran.juzOf(reader.page)) });
    for (const b of modeButtons) b.setAttribute("aria-pressed", String(b.dataset.mode === reader.mode));
    selBar.hidden = reader.selected === null;
    $("sel-ref").textContent = selRef();
    // a fitted page has no room under it: the bar floats over the page, at its top if the verse is under it.
    // Measured once the page shows the selection (the reader marks it after telling its listeners).
    requestAnimationFrame(() => {
      const verse = [...document.querySelectorAll("#reader .v.selected")].at(-1)?.getClientRects();
      if (selBar.hidden || !verse?.length) return;
      const pane = $("reader-pane").getBoundingClientRect();
      selBar.classList.remove("top");
      const barTop = pane.bottom - 12 - selBar.offsetHeight;
      selBar.classList.toggle(
        "top",
        $("reader-pane").classList.contains("fitted") && verse[verse.length - 1].bottom > barTop - 4,
      );
    });
  });
  $("sel-close").addEventListener("click", () => reader.select(null));
  reader.onChange(() => study.pageChanged());
  $("sel-slip").addEventListener("click", () => {
    if (reader.selected === null) return;
    study.addSlip(reader.selected);
    $("sel-slip").textContent = t("noted");
    setTimeout(() => ($("sel-slip").textContent = t("mistake")), 1500);
  });

  const context = () => {
    const first = quran.page(reader.page)[0];
    const info = quran.data.suras[first.sura - 1];
    const sel = reader.selected === null ? "none" : selRef();
    if (shown.id !== riwaya.id) {
      // a chat about another riwaya: the place in its own mushaf. The study is the one shown's, its pages too
      const own = chatsOwn();
      const top = own?.there.verses(first.sura, first.aya);
      const place = own && top ? `page ${own.text.pageOf(first.sura, top.from)}, ` : "";
      const picked = sel === "none" ? sel : (inChat(sel) ?? "unknown");
      return `[reader: showing riwaya ${riwaya.name.en}, but this place is given in this chat's own, ${shown.name.en}: ${place}sura ${first.sura} ${info.tname}, selected ${picked}, test mode ${reader.mode}]`;
    }
    return `[reader: riwaya ${riwaya.name.en}, page ${reader.page}, sura ${first.sura} ${info.tname}, selected ${sel}, test mode ${reader.mode}; ${study.summary()}]`;
  };

  const chat = $("companion") as unknown as AcpChat;
  // What the user is looking at, read by the agent before each message
  chat.context = context;
  // 2:255 and 2:255-257 in answers open the verses in the mushaf (the address, below)
  chat.refs = {
    pattern: /\b\d{1,3}:\d{1,3}(?:-\d{1,3})?\b/,
    link: (ref) => {
      const here = inMushaf(ref);
      return here ? { href: `#v=${here}`, title: t("openVerse", { ref }) } : null;
    },
  };
  // [shamela/941116] in answers: numbered links to the passage, read in the source drawer
  chat.cite = (ref) => {
    const m = /^shamela\/(\d+)$/.exec(ref);
    return m ? { href: `#src=${m[1]}`, title: t("openSource") } : null;
  };
  // The chat goes on from one visit to the next: the latest saved one about this riwaya is opened again (the
  // History has the rest, the other riwayat's too, named so). On a phone, where it's out of sight, only once the
  // reader comes to it: opening one starts an agent and draws the whole conversation, while the mushaf is wanted
  const about = {
    key: chatKey(riwaya),
    label: `${t("appName")} · ${isArabic() ? riwaya.name.ar : riwaya.name.en}`,
  };
  const others = otherMushafs(riwayat, quran);
  let begun: Promise<void> | undefined;
  const beginChat = () =>
    (begun ??= chat.reopen(about.key).then((found) => {
      others.load(); // for the chats about them, a press away in the History now
      if (found) return;
      const before = chat.shadowRoot?.activeElement;
      chat.start("", undefined, about);
      if (!before) (chat.shadowRoot?.activeElement as HTMLElement | null)?.blur(); // start() focuses the box: the reader keeps the keys
    }));
  // Maximised, the chat has the whole width: the mushaf and its handle make way (style.css, .chat-max)
  chat.addEventListener("maximize", (event) =>
    settleSheet($("chat-pane"), () =>
      document.body.classList.toggle("chat-max", (event as CustomEvent<boolean>).detail),
    ),
  );
  // Every Arabic passage of a finished answer, checked against the verified text (src/quotes.ts), the one of
  // the chat's riwaya (a chat from History can be about another: its quotes are checked against its own, once
  // that's loaded); its marks in the page's language
  const checkers = new Map<string, ReturnType<typeof quoteChecker>>();
  let shown = riwaya;
  // the verses such a chat names, by its own riwaya's numbers, are opened in the mushaf shown, at the same words; and
  // what's looked at there is told to it in its numbers
  const between = new Map<string, { here: Between; there: Between }>();
  const chatsOwn = () => {
    const text = others.of(shown);
    if (!text) return null;
    let both = between.get(shown.id);
    if (!both)
      between.set(shown.id, (both = { here: new Between(text, quran), there: new Between(quran, text) }));
    return { text, ...both };
  };
  const inMushaf = (ref: string): string | null => {
    const r = parseRef(ref);
    return (r && chatsOwn()?.here.ref(r.sura, r.from, r.to)) ?? null;
  };
  const inChat = (ref: string): string | null => {
    const r = parseRef(ref);
    return (r && chatsOwn()?.there.ref(r.sura, r.from, r.to)) ?? null;
  };
  chat.addEventListener("about", (event) => {
    const key = (event as CustomEvent<{ key: string } | null>).detail?.key;
    shown = chatRiwaya(key) ?? riwaya;
  });
  chat.check = (passage, sources) => {
    const text = others.of(shown);
    if (!text) return null;
    let check = checkers.get(shown.id);
    if (!check) {
      const name = isArabic() ? shown.name.ar : shown.name.en;
      check = quoteChecker(text, (key, vars) => t(key, { ...vars, riwaya: name }));
      checkers.set(shown.id, check);
    }
    const verdict = check(passage, sources);
    const verse = verdict?.href?.match(/^#v=(.+)$/)?.[1];
    return verdict && verse ? { ...verdict, href: `#v=${inMushaf(verse) ?? verse}` } : verdict;
  };
  const followed = new Set<string>();
  chat.addEventListener("tool", (event) => {
    const call = (event as CustomEvent<ToolEvent>).detail;
    if (call.status !== "completed" || followed.has(call.id)) return;
    const action = readerAction(call.title, call.output);
    if (!action) return;
    followed.add(call.id);
    if ("open" in action) {
      const { sura, from, to } = action.open;
      // its riwaya's mushaf may still be on its way
      void others.get(shown).then(() => {
        const here = chatsOwn()?.here.verses(sura, from, to);
        if (!here) return;
        library.close(); // the verse is shown: the mushaf comes back
        reader.open(sura, here.from, here.to);
      });
    } else reader.setMode(action.mode);
  });

  // asked in the page's language: the companion answers in it
  const asks: Record<string, (ref: string) => string> = {
    meaning: (ref) => t("askMeaning", { ref }),
    similar: (ref) => t("askSimilar", { ref }),
    test: (ref) => t("askTest", { ref }),
  };
  for (const b of selBar.querySelectorAll<HTMLButtonElement>("[data-ask]"))
    b.addEventListener("click", () => {
      const ref = selRef();
      showTab("chat-pane");
      // "Ask…": the agent is told which verse is selected with the message
      void beginChat().then(async () => {
        if (b.dataset.ask === "ask") return chat.focus();
        await others.get(shown);
        chat.send(asks[b.dataset.ask ?? ""](inChat(ref) ?? ref));
      });
    });

  // The panes shown: side by side, both; on a phone, the companion is a sheet over the mushaf (app/ui/phone.ts)
  const tabs = [...document.querySelectorAll<HTMLButtonElement>(".tabs button[data-tab]")];
  const showTab = (id: string) => {
    if (id !== "reader-pane") void beginChat();
    const show = () => {
      if (id === "reader-pane") chat.maximized = false; // the mushaf can't be shown while it's hidden
      for (const tab of tabs) tab.setAttribute("aria-pressed", String(tab.dataset.tab === id));
      // the library is in the mushaf's place, on its tab
      for (const p of document.querySelectorAll(".split > .pane"))
        p.classList.toggle("active", p.id === id || (id === "reader-pane" && p.id === "library-pane"));
    };
    if (chat.maximized) settleSheet($("chat-pane"), show); // smaller and away in one go
    else show();
  };
  const chatShown = () => $("chat-pane").classList.contains("active");
  for (const tab of tabs)
    tab.addEventListener("click", () => showTab(chatShown() ? "reader-pane" : "chat-pane"));
  showTab("reader-pane");

  // Address: #p=12, #v=2:255-257, #src=941116&q=…; true when it moved the reader
  const route = () => {
    const raw = new URLSearchParams(location.hash.slice(1));
    const passage = raw.get("src") ?? "";
    if (/^\d{1,12}$/.test(passage)) {
      showTab("reader-pane");
      void library.openPassage(Number(passage), raw.get("q") ?? "");
      history.replaceState(null, "", location.pathname);
      return false; // the reader stays where it was (at start: on the page it was left on)
    }
    const h = decodeURIComponent(location.hash.slice(1));
    const p = h.match(/^p=(\d+)$/);
    const v = h.startsWith("v=") ? parseRef(h.slice(2)) : null;
    if (p) reader.goPage(Number(p[1]));
    else if (v && quran.valid(v.sura, v.from)) {
      const last = quran.data.suras[v.sura - 1].ayas;
      library.close();
      reader.open(v.sura, v.from, Math.min(Math.max(v.to, v.from), last));
      showTab("reader-pane");
      // a verse opened from the chat: the mushaf comes back to show it
      chat.maximized = false;
    } else return false;
    history.replaceState(null, "", location.pathname);
    return true;
  };
  // Back where the last visit left off (app/ui/view.ts), unless the address asks for a verse or a passage
  const last = location.hash.length > 1 ? null : savedView(riwaya);
  window.addEventListener("hashchange", route);
  if (!route()) reader.goPage(rememberedPage(riwaya));
  if (last) {
    reader.resume(last.mode, last.selected, last.revealed);
    if (last.player) player.open();
    if (last.library) library.open();
    else if (last.study) study.open(last.study);
    if (last.chatMaximized) chat.maximized = true;
    showTab(last.tab);
    // scrolled as it was once the fonts and the page's fit have settled (a fitted page doesn't scroll)
    void document.fonts.ready.then(() =>
      requestAnimationFrame(() => requestAnimationFrame(() => ($("reader-pane").scrollTop = last.scroll))),
    );
  }
  const viewChanged = keepView(
    riwaya,
    () => ({
      mode: reader.mode,
      selected: reader.selected,
      revealed: reader.revealed,
      scroll: Math.round($("reader-pane").scrollTop),
      library: library.isOpen,
      study: study.isOpen ? study.tab : null,
      player: !$("player").hidden,
      chatMaximized: chat.maximized,
      tab: tabs.find((tab) => tab.getAttribute("aria-pressed") === "true")?.dataset.tab ?? "reader-pane",
    }),
    $("reader-pane"),
  );
  reader.onChange(viewChanged);
  whenIdle(quran.readySearch());
  void tilawa.then((here) => here?.ahead());
  chat.addEventListener("maximize", viewChanged);
  // beside the mushaf, the companion is in sight from the start, or once the window is widened
  const narrow = matchMedia(PHONE);
  if (!narrow.matches) void beginChat();
  else narrow.addEventListener("change", () => !narrow.matches && void beginChat());

  // in the Android app: where its companion is (llamatop on one of the reader's computers)
  if (android) androidCompanion($("chat-pane"), android);

  phone({
    turn: (step) => reader.goPage(reader.page + step, "left"),
    canTurn: (step) => reader.page + step >= 1 && reader.page + step <= 604,
    beside: (step, box) => {
      const n = reader.page + step;
      const page = reader.take(n);
      box.append(page);
      fit.dress(page, n);
      return reader.topOf(n);
    },
    sheet: (open) => showTab(open ? "chat-pane" : "reader-pane"),
    sheetFull: (full) => (chat.maximized = full),
    sheetIsFull: () => chat.maximized,
    layers: [
      { name: "picker", el: $("picker"), isOpen: () => !$("picker").hidden, close: () => picker.close() },
      { name: "verse", el: verseMenu.el, isOpen: () => verseMenu.isOpen, close: () => verseMenu.close() },
      {
        name: "settings",
        el: $("settings-menu"),
        isOpen: () => !$("settings-menu").hidden,
        close: () => settings.close(),
      },
      {
        name: "save",
        el: player.saveMenu,
        isOpen: () => !player.saveMenu.hidden,
        close: () => player.closeSaveMenu(),
      },
      { name: "study", el: $("study"), isOpen: () => study.isOpen, close: () => study.close() },
      { name: "library", el: $("library-pane"), isOpen: () => library.isOpen, close: () => library.close() },
      { name: "companion", el: $("chat-pane"), isOpen: chatShown, close: () => showTab("reader-pane") },
    ],
  });
}

start().catch((e: unknown) => {
  console.error(e);
  const message = document.createElement("p");
  message.className = "muted center";
  message.textContent = t("loadFailed");
  $("reader").replaceChildren(message);
});
