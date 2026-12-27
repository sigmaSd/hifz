// hifz's server, for the browser (app/serve.ts, from the checkout) and the desktop app (shell/electron/main.ts):
// the page and the companion's routes on 127.0.0.1, behind the site's guard (src/server/site.ts). The companion
// is Claude, Codex or opencode, run through acp-chat on the user's own subscriptions, limited to hifz's tools
// (src/server/setup.ts), and every chat is saved as it goes (<data>/chats). With the classical library in the
// config, it reads tafsir too, and the page's Library opens its books.
//
// The companion is made afresh whenever what it's made from changes (the config, the Quran data the tools
// read): the agents are stopped and the next message starts new ones, so nothing runs on old settings or an
// old text. The config names the riwaya the reader shows (src/riwayat.ts), chosen from the page (/riwaya):
// the companion's tools read that riwaya's mushaf, and a chat begun in another one's goes on in its own (./chats.ts).

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, statSync, unwatchFile, watchFile } from "node:fs";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { listen as onTailnet, type TailnetListener } from "@sigmasd/tailnet";
import { join } from "node:path";
import { librarySetup, withLibrary } from "../library-setup.ts";
import { DatabaseSync } from "node:sqlite";
import { ChatStore, chatServer, remote, speech, type AgentSpec } from "@sigmasd/acp-chat";
import { libraryReader, type Library } from "../library.ts";
import { shamelaTools } from "../shamela.ts";
import type { Tool } from "@sigmasd/acp-chat/tools";
import { FIRST, RIWAYAT, riwayaOf, type Riwaya } from "../riwayat.ts";
import { type Chats, chatsByRiwaya } from "./chats.ts";
import { serve } from "./node-http.ts";
import {
  checkShamela,
  companionSetup,
  DICTATION_LANGUAGES,
  loadConfig,
  riwayaIn,
  SPEECH_MODEL,
  SPEECH_SOURCES,
  withRiwaya,
  type ToolCommand,
} from "./setup.ts";
import { libraryRoute } from "./library.ts";
import { offlineRecitations } from "./offline.ts";
import { LIBRARY_PORT, site, type RiwayaState, type SiteOptions } from "./site.ts";

export type HifzOptions = {
  /** The built page (app/ui/dist). */
  page: string;
  /** Where else the page's files are (the desktop app's data folder: the mushaf, the recitations' timings). */
  more?: string;
  /** hifz's own folder: the chats, the agents' empty working folder. */
  data: string;
  /** The config (the classical library, a speech model). */
  configFile: string;
  /** Each riwaya's mushaf, as the tools read it (its file watched: a new one starts the companion afresh). */
  mushafs: Mushafs;
  /** What the guard's cookie must carry. */
  token: string;
  /** 0: any free port. */
  port: number;
  /** The agents, looked for each time the companion is made. */
  agents: () => AgentSpec[];
  tools: ToolCommand;
  /** Dictation, when the speech model is there. */
  speech: boolean;
  /** The ffmpeg dictation decodes the recordings with: "ffmpeg", on PATH, unless given. */
  ffmpeg?: string;
  /**
   * Dictation's engine, when acp-chat is bundled (the desktop app): a copy of its dist/speech-worker.mjs, on
   * disk, with transcribe-cpp in a node_modules beside it (tools/speech-modules.ts).
   */
  speechWorker?: string;
  prepare?: SiteOptions["prepare"];
  desktop?: SiteOptions["desktop"];
  android?: SiteOptions["android"];
  /** Told when the companion starts an answer; what it returns, when the answer ends (the phone's notification). */
  answering?: () => (() => void) | void;
  /** The library's books for the user's own devices on the tailnet (the Android app reads them there): its
   *  routes only, read-only, on LIBRARY_PORT. Without Tailscale, nothing. */
  shareLibrary?: boolean;
  /** Where the library is read when there's none here (one of the Android app's computers). */
  remoteLibrary?: SiteOptions["remoteLibrary"];
  /** What happened (a config changed…): the terminal, or the desktop app's journal. */
  say?: (line: string) => void;
};

export type Hifz = { port: number; describe(): string; close(): void };

/**
 * Where each riwaya's mushaf is (the built data the tools and the page read), and whether it's there: the
 * desktop and Android apps' data folder (src/data.ts dataFolder), which can fetch and build one that isn't
 * (`prepare`), or the checkout's app/ui/public (tools/build-data.ts builds them).
 */
export type Mushafs = {
  quranFile(riwaya: Riwaya): string;
  ready(riwaya: Riwaya): boolean;
  prepare?(riwaya: Riwaya, say?: (line: string) => void): Promise<void>;
};

type Companion = {
  chat: Chats;
  /** The riwaya read, a new chat's. */
  riwaya: Riwaya;
  library: string | undefined;
  /** The library to read in the page (opened read-only here too): its books, and the passages cited. */
  books: Library | null;
  speech: string | null;
  /** The companion's library tools, for the user's phone (shareLibrary): made the first time it asks. */
  tools(): Tool[] | null;
  close(): void;
};

/** Starts the server: rejects when the config is wrong or the port taken. */
export async function startHifz(options: HifzOptions): Promise<Hifz> {
  const say = options.say ?? console.log;
  // The agents' working folder: empty, so there's nothing there for them to read.
  const work = `${options.data}/agent`;
  mkdirSync(work, { recursive: true, mode: 0o700 });

  /** The riwaya the config names, when its mushaf is here; else the first. */
  const reading = (): Riwaya => {
    const chosen = riwayaIn(loadConfig(options.configFile));
    return options.mushafs.ready(chosen) ? chosen : FIRST;
  };

  function companion(): Companion {
    const config = loadConfig(options.configFile);
    const riwaya = reading();
    const missing = config.shamela ? checkShamela(config.shamela) : null;
    if (missing)
      throw new Error(
        `classical library: ${missing}. Fix ${options.configFile}, or remove "shamela" from it`,
      );
    // dictation (the panel's microphone): transcribe.cpp runs it on this computer, in Arabic or English picked
    // next to the microphone, or on Auto in the language the model hears (Cohere Transcribe 2 tells by itself).
    // The shared model, when it isn't here yet, is offered for download by the microphone itself; a model of
    // the config's own only when it's there.
    const here = (file: string) => (existsSync(file) ? file : null);
    const own = config.speech !== undefined;
    const dictation = !options.speech ? null : own ? here(config.speech!) : SPEECH_MODEL;
    const log = (line: string) => {
      if (process.env.HIFZ_DEBUG) console.error(line);
    };
    const dictating = {
      ...(!dictation && options.android
        ? {
            // the phone: the computer's speech model (llamatop's), the one its companion comes from; none here
            transcribe: remote(undefined, { computer: () => options.android?.computer() ?? null, log }),
            dictationLanguages: DICTATION_LANGUAGES,
          }
        : {}),
      ...(dictation
        ? {
            // the main PC's speech model first, over Tailscale (llamatop's), when one of the user's computers
            // has one; this computer's when it's off or slow (acp-chat's remote: the panel says so then)
            transcribe: remote(
              speech({
                languageModels: Object.fromEntries(
                  DICTATION_LANGUAGES.map((language) => [language, dictation]),
                ),
                model: dictation, // Auto: no language given, the model detects it
                ...(options.ffmpeg ? { ffmpeg: options.ffmpeg } : {}),
                ...(options.speechWorker ? { worker: options.speechWorker } : {}),
                ...(own ? {} : { sources: SPEECH_SOURCES }),
                log,
              }),
              { log },
            ),
            dictationLanguages: DICTATION_LANGUAGES,
          }
        : {}),
    };
    // every chat saved as it goes, to reopen and go on with (the History in the panel)
    const store = new ChatStore(`${options.data}/chats`);
    const chat = chatsByRiwaya({
      current: riwaya,
      ready: (own) => options.mushafs.ready(own),
      store,
      server: (own) =>
        chatServer({
          agents: options.agents(),
          cwd: work,
          // no library here: the computer's, its tools through Hifz there (the Android app)
          setup: companionSetup(
            { ...config, riwaya: own.id },
            options.tools,
            options.mushafs.quranFile(own),
            config.shamela ? null : (options.remoteLibrary?.() ?? null),
          ),
          // dictation isn't one chat's: the riwaya read's server has it
          ...(own.id === riwaya.id ? dictating : {}),
          store,
          ...(options.answering ? { answering: options.answering } : {}),
          log,
        }),
    });
    const databases = config.shamela
      ? [
          new DatabaseSync(`${config.shamela}/bm25_shamela.db`, { readOnly: true }),
          new DatabaseSync(`${config.shamela}/meta.db`, { readOnly: true }),
          // the books' own spelling, when it was fetched (src/library-original.ts)
          ...(existsSync(`${config.shamela}/original.db`)
            ? [new DatabaseSync(`${config.shamela}/original.db`, { readOnly: true })]
            : []),
        ]
      : [];
    let tools: Tool[] | null = null;
    return {
      chat,
      riwaya,
      tools: () => (databases.length >= 2 ? (tools ??= shamelaTools(databases[0], databases[1])) : null),
      library: config.shamela,
      books: databases.length >= 2 ? libraryReader(databases[0], databases[1], databases[2] ?? null) : null,
      speech: dictation,
      close() {
        chat.close();
        for (const database of databases) database.close();
      },
    };
  }

  const describe = (c: Companion) =>
    [
      `Riwaya: ${c.riwaya.name.en}`,
      c.library ? `Classical library: ${c.library}` : `No classical library (${options.configFile})`,
      c.speech
        ? `Dictation: ${c.speech}${existsSync(c.speech) ? "" : " (not downloaded yet: the microphone offers it)"}`
        : options.speech
          ? `No dictation (no speech model at ${SPEECH_MODEL})`
          : options.android
            ? "Dictation: the computer's speech model (llamatop's)"
            : "No dictation here",
    ].join("\n");

  const watched = [
    [options.configFile, "The config"],
    ...RIWAYAT.map(
      (riwaya) => [options.mushafs.quranFile(riwaya), `${riwaya.name.en}'s Quran data`] as const,
    ),
  ] as const;
  /** Each watched file's mtime (0: not there), as the companion was made from them. */
  const stamps = () =>
    new Map<string, number>(
      watched.map(([file]) => [file, statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0]),
    );
  let seen = stamps();
  let current = companion();
  /** The companion made again, on what's there now. */
  const afresh = (what: string) => {
    try {
      const files = stamps();
      const fresh = companion();
      const old = current;
      current = fresh;
      seen = files;
      old.close();
      say(`${what} changed: the companion starts afresh. ${describe(fresh)}`);
    } catch (error) {
      say(`${what} changed, but the companion keeps its setup: ${(error as Error).message}`);
    }
  };
  // (not on a phone: nothing there changes them but Hifz, and looking every 1.5 s would keep it awake)
  if (!options.android)
    for (const [file, what] of watched) {
      // polled: it notices a file that appears, is replaced or goes, as editors and the build do
      watchFile(file, { interval: 1500 }, (now, before) => {
        if (now.mtimeMs === before.mtimeMs && now.size === before.size) return;
        // what the companion was made from already (a riwaya chosen here), or another riwaya's text: nothing new
        if (now.mtimeMs === seen.get(file)) return;
        if (file !== options.configFile && file !== options.mushafs.quranFile(current.riwaya)) return;
        afresh(what);
      });
    }
  /** The phone's computers, chosen in the page: the companion starts afresh on them at once. */
  const android = options.android && {
    ...options.android,
    setComputer(url: string) {
      options.android!.setComputer(url);
      afresh("The config");
    },
    setBooks(url: string | null) {
      options.android!.setBooks(url);
      afresh("The config");
    },
  };

  // the riwaya the reader reads, chosen in the page's settings: fetched first if it isn't here (the desktop
  // app's), then named in the config; the companion starts afresh on its text, and the page loads again
  const riwayat = {
    state: (): RiwayaState => ({
      current: current.riwaya.id,
      ready: RIWAYAT.filter((r) => options.mushafs.ready(r)).map((r) => r.id),
      canFetch: options.mushafs.prepare !== undefined,
    }),
    async choose(id: string) {
      const riwaya = riwayaOf(id);
      if (!riwaya) throw new Error(`No riwaya ${id}`);
      if (!options.mushafs.ready(riwaya)) {
        if (!options.mushafs.prepare) throw new Error(`${riwaya.name.en}'s mushaf isn't here`);
        await options.mushafs.prepare(riwaya, say);
      }
      withRiwaya(options.configFile, riwaya);
      afresh("The riwaya");
    },
  };

  // the classical library set up from the page, where it isn't: into the config's folder if it names one,
  // else ~/Shamela (the desktop app lets the user pick another); the server opens it once it's named
  const setup = librarySetup({
    folder: loadConfig(options.configFile).shamela ?? join(homedir(), "Shamela"),
    lookup: (folder, progress, signal) =>
      step(
        options.tools("shamela-meta"),
        "the lookup table",
        folder,
        (r) => progress(r.done, r.total),
        signal,
      ),
    original: (folder, progress, signal) =>
      step(options.tools("shamela-original"), "the original text", folder, progress, signal),
    configure: (folder) => withLibrary(options.configFile, folder),
    log: say,
  });

  // recitations kept for listening offline, in hifz's own folder
  const offline = offlineRecitations(join(options.data, "recitations"));

  // the guard needs the port, known once listening: the handler is made then
  let handler: (request: Request) => Promise<Response> = async () => new Response(null, { status: 503 });
  let server;
  try {
    server = await serve((request) => handler(request), "127.0.0.1", options.port);
  } catch (error) {
    current.close();
    for (const [file] of watched) unwatchFile(file);
    throw error;
  }
  const port = (server.address() as AddressInfo).port;
  handler = site({
    folder: options.page,
    ...(options.more ? { more: options.more } : {}),
    token: options.token,
    port,
    chat: (request) => current.chat.handle(request),
    library: () => current.books,
    // not on the phone: it has no room for the books, and reads one of the computers'
    ...(options.android ? {} : { setup }),
    ...(options.prepare ? { prepare: options.prepare } : {}),
    ...(options.desktop ? { desktop: options.desktop } : {}),
    ...(android ? { android } : {}),
    ...(options.remoteLibrary ? { remoteLibrary: options.remoteLibrary } : {}),
    offline,
    riwayat,
  });

  // the books for the user's phone: its Hifz has no library of its own (shell/android/main.ts)
  let shared: TailnetListener | null = null;
  if (options.shareLibrary) {
    shared = await onTailnet(
      (req, res) => {
        const url = new URL(req.url ?? "/", "http://hifz");
        const send = (status: number, body: unknown) => {
          res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
          res.end(JSON.stringify(body));
        };
        // the companion's library tools (app/shamela-tools.ts, SHAMELA_REMOTE): their list, and a call
        if (url.pathname === "/tools" && req.method === "GET") {
          const tools = current.tools();
          if (!tools) return send(503, { error: "No classical library here." });
          return send(
            200,
            tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              input: tool.input,
              optional: tool.optional,
            })),
          );
        }
        if (url.pathname.startsWith("/tools/") && req.method === "POST") {
          const tool = current.tools()?.find((t) => t.name === url.pathname.slice("/tools/".length));
          if (!tool) return send(404, { error: "No such tool." });
          const chunks: Buffer[] = [];
          req.on("data", (chunk: Buffer) => chunks.push(chunk));
          req.on("end", () => {
            void (async () => {
              try {
                const args = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<
                  string,
                  unknown
                >;
                send(200, { text: await tool.run(args) });
              } catch (error) {
                send(200, { error: (error as Error).message });
              }
            })();
          });
          return;
        }
        const answer =
          req.method === "GET" && !url.pathname.startsWith("/library/setup")
            ? libraryRoute(url, current.books)
            : null;
        const sent = answer ?? new Response(JSON.stringify({ error: "Nothing here." }), { status: 404 });
        void sent.arrayBuffer().then((body) => {
          res.writeHead(sent.status, { "content-type": "application/json; charset=utf-8" });
          res.end(Buffer.from(body));
        });
      },
      { port: LIBRARY_PORT, app: "Hifz" },
    );
  }

  return {
    port,
    describe: () => describe(current),
    close() {
      for (const [file] of watched) unwatchFile(file);
      // a library download under way stops with hifz (its process with it); the next start goes on from it
      setup.stop();
      shared?.close();
      offline.stop();
      current.close();
      server.closeAllConnections();
      server.close();
    },
  };
}

/**
 * One of the library's setup steps, run by its script in a process of its own (app/shamela-meta.ts,
 * app/shamela-original.ts): each JSON line it prints with a `total` is a report of how far it is.
 */
function step<Report extends { done: number; total: number }>(
  run: ReturnType<ToolCommand>,
  what: string,
  folder: string,
  report: (line: Report) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(run.command, [...run.args, folder], {
      env: { ...process.env, ...run.env },
      stdio: ["ignore", "pipe", "pipe"],
      signal,
    });
    let rest = "";
    let problem = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line) as Report;
          if (parsed.done !== undefined && parsed.total) report(parsed);
        } catch {
          // not a report
        }
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => (problem = (problem + chunk).slice(-2000)));
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`${what}: ${problem.trim() || `exit ${code}`}`)),
    );
  });
}
