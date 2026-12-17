// `node tools/eval.ts`: asks the companion the questions of eval/questions.json, each in a new conversation
// with the same instructions and tools as the app, and scores each answer: were the expected tools called,
// and does every Arabic passage check against the verified text (src/quotes.ts)? So a change to the
// instructions or the model shows up as numbers, not impressions.
//
//   --agent claude|codex|opencode    (claude)
//   --model NAME                     in the agent's own naming (opencode-go/deepseek-v4.1-flash)
//   --only id,id                     some questions only
//   --rescore local/eval/<file>.json  score saved answers again (after a change to the checks), asking nothing
//
// Results: local/eval/<time>-<agent>.json (each answer whole, its tool calls and its verdicts), and a table.
// It uses your subscription like the app does: one answer per question.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Agent, claude, codex, opencode } from "@sigmasd/acp-chat";
import { TOOL_NAMES } from "../src/companion.ts";
import { checkoutTools, companionSetup, loadConfig, SHAMELA_TOOLS } from "../src/server/setup.ts";
import { passages, quoteChecker } from "../src/quotes.ts";
import { Quran, type QuranData } from "../src/quran.ts";

/** `needs: "shamela"`: asked only when the classical library is configured. */
type Question = {
  id: string;
  context: string;
  ask: string;
  tools: string[];
  quotes: boolean;
  needs?: string;
};

const root = fileURLToPath(new URL("..", import.meta.url));
const options = { agent: "claude", model: "", only: [] as string[], rescore: "" };
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index++) {
  const [flag, inline] = argv[index].split("=", 2);
  const value = inline ?? argv[++index];
  if (flag === "--agent" && value && ["claude", "codex", "opencode"].includes(value)) options.agent = value;
  else if (flag === "--model" && value) options.model = value;
  else if (flag === "--only" && value) options.only = value.split(",");
  else if (flag === "--rescore" && value) options.rescore = value;
  else {
    console.error(
      "usage: node tools/eval.ts [--agent claude|codex|opencode] [--model NAME] [--only id,id] [--rescore FILE]",
    );
    process.exit(1);
  }
}

// the questions are about the Qalun mushaf, its verse numbers
const quranFile = `${root}app/ui/public/quran/qalun.json`;
const quran = new Quran(JSON.parse(readFileSync(quranFile, "utf8")) as QuranData);
const check = quoteChecker(quran);
const { questions } = JSON.parse(readFileSync(`${root}eval/questions.json`, "utf8")) as {
  questions: Question[];
};
const config = loadConfig(`${root}local/config.json`);
const asked = (
  options.only.length > 0 ? questions.filter((q) => options.only.includes(q.id)) : questions
).filter((q) => q.needs !== "shamela" || config.shamela);

type Call = { title: string; input?: unknown; output?: string; status: string };
type Result = Question & {
  seconds: number;
  stop: string;
  used: string[];
  verdicts: ({ passage: string } & NonNullable<ReturnType<typeof check>>)[];
  refused: string[];
  problems: string[];
  calls: Call[];
  text: string;
};

const toolName = (title: string) =>
  [...TOOL_NAMES, ...SHAMELA_TOOLS].find((name) =>
    new RegExp(`(?:^|[^A-Za-z0-9])${name}(?![A-Za-z0-9_])`).test(title),
  ) ?? title;

/** What an answer did, and what's wrong with it: the expected tools not called, quotes not checking. */
function score(
  question: Question,
  answer: Pick<Result, "seconds" | "stop" | "refused" | "calls" | "text">,
): Result {
  const used = answer.calls.map((call) => toolName(call.title));
  const sources = answer.calls.flatMap((call) => (call.output ? [call.output] : []));
  const verdicts = passages(answer.text).flatMap((passage) => {
    const verdict = check(passage, sources);
    return verdict ? [{ passage, ...verdict }] : [];
  });
  const problems = [
    ...(answer.stop !== "end_turn" ? [`stopped: ${answer.stop}`] : []),
    ...(question.tools.length > 0 && !question.tools.some((tool) => used.includes(tool))
      ? [`no ${question.tools.join(" or ")}`]
      : []),
    ...verdicts.filter((verdict) => !verdict.ok).map((verdict) => `quote ${verdict.note}`),
    ...(question.quotes && !verdicts.some((verdict) => verdict.ok) ? ["no checked quote"] : []),
    ...answer.refused.map((title) => `refused ${title}`),
  ];
  return { ...question, ...answer, used, verdicts, problems };
}

function report(result: Result): void {
  const verified = result.verdicts.filter((verdict) => verdict.ok).length;
  const warned = result.verdicts.length - verified;
  console.log(
    `${result.problems.length === 0 ? "pass" : "FAIL"}  ${result.id.padEnd(22)} ${String(result.seconds).padStart(4)}s  ` +
      `tools ${result.used.join(",") || "-"}  quotes ${verified}\u2713 ${warned}\u26A0` +
      (result.problems.length > 0 ? `\n      ${result.problems.join("; ")}` : ""),
  );
}

function summary(results: Result[]): number {
  const passed = results.filter((result) => result.problems.length === 0).length;
  const quotes = results.flatMap((result) => result.verdicts);
  console.log(
    `\n${passed}/${results.length} passed; quotes ${quotes.filter((v) => v.ok).length} verified, ` +
      `${quotes.filter((v) => !v.ok).length} warned`,
  );
  return passed;
}

if (options.rescore) {
  const saved = JSON.parse(readFileSync(options.rescore, "utf8")) as { agent: string; results: Result[] };
  console.log(`${saved.agent}, scored again: ${saved.results.length} answers\n`);
  const results = saved.results.map((result) =>
    score(questions.find((q) => q.id === result.id) ?? result, result),
  );
  results.forEach(report);
  summary(results);
  process.exit(0);
}

const work = `${root}local/agent`;
mkdirSync(work, { recursive: true });
const specs = { claude, codex, opencode };
const spec = specs[options.agent as keyof typeof specs]({
  root,
  ...(options.model ? { model: options.model } : {}),
});
const agent = await Agent.start(spec, {
  cwd: work,
  setup: companionSetup({ ...config, riwaya: "qalun" }, checkoutTools(root), quranFile),
});
console.log(`${agent.name}${options.model ? ` \u00B7 ${options.model}` : ""}: ${asked.length} questions\n`);

/** An answer that takes longer than this is stopped. */
const LIMIT_MS = 4 * 60_000;

const results: Result[] = [];
for (const question of asked) {
  const session = await agent.newSession();
  const started = Date.now();
  const calls = new Map<string, Call>();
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
  if (results.length === 0 && stop.startsWith("error:") && !text && calls.size === 0) {
    // the agent can't answer at all (not signed in, no such model): the other questions would fail the same way
    console.error(`${agent.name} couldn't answer: ${stop.slice(7)}`);
    agent.close();
    process.exit(1);
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  const result = score(question, { seconds, stop, refused, calls: [...calls.values()], text });
  results.push(result);
  report(result);
}
agent.close();

const passed = summary(results);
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
