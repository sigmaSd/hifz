import { expect, test } from "vite-plus/test";
import { readerAction, ToolError, TOOL_NAMES, tools } from "../src/companion.ts";
import { quran } from "./_quran.ts";

const all = tools(quran);
const run = (name: string, input: Record<string, unknown>) =>
  all.find((tool) => tool.name === name)!.run(input) as string;

test("tools: the names the agent is allowed are the tools'", () => {
  expect(all.map((tool) => tool.name)).toEqual(TOOL_NAMES);
});

test("tools: get_verses returns the verified text verbatim", () => {
  const r = JSON.parse(run("get_verses", { sura: 1, from_aya: 1, to_aya: 7 })) as {
    verses: { ref: string; text: string }[];
  };
  expect(r.verses).toHaveLength(7);
  expect(r.verses[1].text).toBe(quran.data.uthmani[1]);
  // one verse when to_aya is left out
  expect(
    (JSON.parse(run("get_verses", { sura: 2, from_aya: 255 })) as { verses: unknown[] }).verses,
  ).toHaveLength(1);
});

test("tools: bad input is a ToolError the model can correct", () => {
  expect(() => run("get_verses", { sura: 1, from_aya: 1, to_aya: 9 })).toThrow(ToolError);
  expect(() => run("get_verses", { sura: 2, from_aya: 1, to_aya: 60 })).toThrow(ToolError);
  expect(() => run("open_verse", { sura: 115, from_aya: 1 })).toThrow(ToolError);
  expect(() => run("set_test_mode", { mode: "blind" })).toThrow(ToolError);
});

test("reader: a finished open_verse or set_test_mode is followed, however the agent names it", () => {
  const opened = run("open_verse", { sura: 2, from_aya: 255, to_aya: 257 });
  const hidden = run("set_test_mode", { mode: "hidden" });
  const open = { open: { sura: 2, from: 255, to: 257 } };
  expect(readerAction("mcp__hifz__open_verse", opened)).toEqual(open); // Claude
  expect(readerAction("hifz_open_verse", opened)).toEqual(open); // opencode
  expect(readerAction("mcp.hifz.open_verse", opened)).toEqual(open); // Codex
  expect(readerAction("hifz: set_test_mode", hidden)).toEqual({ mode: "hidden" });
  expect(readerAction("mcp__hifz__open_verse", run("open_verse", { sura: 2, from_aya: 255 }))).toEqual({
    open: { sura: 2, from: 255, to: 255 },
  });
  // anything else: nothing to do
  expect(readerAction("mcp__hifz__get_verses", opened)).toBeNull();
  expect(readerAction("mcp__hifz__open_verses", opened)).toBeNull();
  expect(readerAction("mcp__hifz__open_verse", "Error: sura must be an integer from 1 to 114")).toBeNull();
  expect(readerAction("mcp__hifz__open_verse", undefined)).toBeNull();
});
