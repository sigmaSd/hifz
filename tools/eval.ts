// `node tools/eval.ts`: asks the companion the questions of eval/questions.json, each in a new conversation
// with the same instructions and tools as the app, and scores each answer: were the expected tools called,
// and does every Arabic passage check against the verified text (src/quotes.ts)? So a change to the
// instructions or the model shows up as numbers, not impressions.
//
//   --agent claude|codex|opencode    (claude)
//   --model NAME                     in the agent's own naming (opencode-go/deepseek-v4.1-flash)
//   --only id,id                     some questions only
//
// Results: local/eval/<time>-<agent>.json (each answer whole, its tool calls and its verdicts), and a table.
// It uses your subscription like the app does: one answer per question.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Agent, claude, codex, opencode } from "acp-chat";
import { INSTRUCTIONS, SERVER, TOOL_NAMES } from "../src/companion.ts";
import { passages, quoteChecker } from "../src/quotes.ts";
import { Quran, type QuranData } from "../src/quran.ts";

type Question = { id: string; context: string; ask: string; tools: string[]; quotes: boolean };

const root = fileURLToPath(new URL("..", import.meta.url));
const options = { agent: "claude", model: "", only: [] as string[] };
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index++) {
  const [flag, inline] = argv[index].split("=", 2);
  const value = inline ?? argv[++index];
  if (flag === "--agent" && value && ["claude", "codex", "opencode"].includes(value)) options.agent = value;
  else if (flag === "--model" && value) options.model = value;
  else if (flag === "--only" && value) options.only = value.split(",");
  else {
    console.error("usage: node tools/eval.ts [--agent claude|codex|opencode] [--model NAME] [--only id,id]");
    process.exit(1);
  }
}

const quran = new Quran(
  JSON.parse(readFileSync(`${root}app/ui/public/quran/quran.json`, "utf8")) as QuranData,
);
const check = quoteChecker(quran);
const { questions } = JSON.parse(readFileSync(`${root}eval/questions.json`, "utf8")) as {
  questions: Question[];
};
const asked = options.only.length > 0 ? questions.filter((q) => options.only.includes(q.id)) : questions;

const work = `${root}local/agent`;
mkdirSync(work, { recursive: true });
const specs = { claude, codex, opencode };
const spec = specs[options.agent as keyof typeof specs]({
  root,
  ...(options.model ? { model: options.model } : {}),
});
const agent = await Agent.start(spec, {
  cwd: work,
  setup: {
    instructions: INSTRUCTIONS,
    toolServers: [
      { name: SERVER, command: process.execPath, args: [`${root}app/chat-tools.ts`], tools: TOOL_NAMES },
    ],
  },
});
console.log(`${agent.name}${options.model ? ` · ${options.model}` : ""}: ${asked.length} questions\n`);

const toolName = (title: string) =>
  TOOL_NAMES.find((name) => new RegExp(`(?:^|[^A-Za-z0-9])${name}(?![A-Za-z0-9_])`).test(title)) ?? title;
/** An answer that takes longer than this is stopped. */
const LIMIT_MS = 4 * 60_000;

const results = [];
for (const question of asked) {
  const session = await agent.newSession();
  const started = Date.now();
  const calls = new Map<string, { title: string; input?: unknown; output?: string; status: string }>();
  let text = "";
  let stop = "";
  const refused: string[] = [];
  const timer = setTimeout(() => session.cancel(), LIMIT_MS);
  try {
    for await (const event of session.prompt(`${question.context}\n\n${question.ask}`)) {
      if (event.type === "text") text += event.text;
      else if (event.type === "tool") {
        const known = calls.get(event.id);
        calls.set(event.id, {
          title: event.title || known?.title || "",
          input: event.input ?? known?.input,
          output: event.output ?? known?.output,
          status: event.status || known?.status || "",
        });
      } else if (event.type === "refused") refused.push(event.title);
      else if (event.type === "end") stop = event.stopReason;
    }
  } catch (error) {
    stop = `error: ${(error as Error).message}`;
  } finally {
    clearTimeout(timer);
    agent.forget(session);
  }
  const used = [...calls.values()].map((call) => toolName(call.title));
  const sources = [...calls.values()].flatMap((call) => (call.output ? [call.output] : []));
  const verdicts = passages(text).flatMap((passage) => {
    const verdict = check(passage, sources);
    return verdict ? [{ passage, ...verdict }] : [];
  });
  const warned = verdicts.filter((verdict) => !verdict.ok);
  const problems = [
    ...(stop !== "end_turn" ? [`stopped: ${stop}`] : []),
    ...(question.tools.length > 0 && !question.tools.some((tool) => used.includes(tool))
      ? [`no ${question.tools.join(" or ")}`]
      : []),
    ...warned.map((verdict) => `quote ${verdict.note}`),
    ...(question.quotes && !verdicts.some((verdict) => verdict.ok) ? ["no checked quote"] : []),
    ...refused.map((title) => `refused ${title}`),
  ];
  const seconds = Math.round((Date.now() - started) / 1000);
  results.push({
    ...question,
    seconds,
    stop,
    used,
    verdicts,
    refused,
    problems,
    calls: [...calls.values()],
    text,
  });
  if (results.length === 1 && stop.startsWith("error:") && !text && calls.size === 0) {
    // the agent can't answer at all (not signed in, no such model): the other questions would fail the same way
    console.error(`${agent.name} couldn't answer: ${stop.slice(7)}`);
    agent.close();
    process.exit(1);
  }
  const verified = verdicts.filter((verdict) => verdict.ok).length;
  console.log(
    `${problems.length === 0 ? "pass" : "FAIL"}  ${question.id.padEnd(22)} ${String(seconds).padStart(4)}s  ` +
      `tools ${used.join(",") || "-"}  quotes ${verified}✓ ${warned.length}⚠` +
      (problems.length > 0 ? `\n      ${problems.join("; ")}` : ""),
  );
}
agent.close();

const passed = results.filter((result) => result.problems.length === 0).length;
const quotes = results.flatMap((result) => result.verdicts);
console.log(
  `\n${passed}/${results.length} passed; quotes ${quotes.filter((v) => v.ok).length} verified, ` +
    `${quotes.filter((v) => !v.ok).length} warned`,
);
mkdirSync(`${root}local/eval`, { recursive: true });
const file = `${root}local/eval/${new Date().toISOString().replace(/[:.]/g, "-")}-${options.agent}.json`;
writeFileSync(
  file,
  JSON.stringify(
    { agent: agent.name, model: options.model || null, passed, total: results.length, results },
    null,
    2,
  ),
);
console.log(`Answers: ${file}`);
