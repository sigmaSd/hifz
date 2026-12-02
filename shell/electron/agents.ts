// The companion's agents in the desktop app. The ACP adapters are bundled with hifz (dist/app/claude-agent-acp.mjs,
// codex-acp.mjs: a few MB) and run on Electron's own Node (ELECTRON_RUN_AS_NODE), so nothing needs Node
// installed. They don't bring their own Claude Code or Codex (some 800 MB): they run the user's, found where it
// was installed (src/clis.ts), signed in to their own subscription. opencode speaks ACP itself.
//
// One not found is offered as "not installed" (acp-chat shows an agent whose command isn't a full path that
// way), and the page says where to get it (app/ui/agents.ts).

import { claude, codex, opencode, type AgentSpec } from "@sigmasd/acp-chat";
import { join } from "node:path";
import { findCli } from "../../src/clis.ts";

/** Electron as Node, for the adapters and the tool servers. */
export const AS_NODE = { ELECTRON_RUN_AS_NODE: "1" };

/** `base` run as the bundled `adapter` on Electron's Node, with `env` telling it where the user's program is. */
function bundled(base: AgentSpec, adapter: string, env: Record<string, string>): AgentSpec {
  return {
    ...base,
    command: process.execPath,
    args: [adapter],
    prepare(setup) {
      const prepared = base.prepare(setup);
      return { ...prepared, env: { ...prepared.env, ...AS_NODE, ...env } };
    },
  };
}

/** The agents, looked for now: `scripts` is the folder of the bundled adapters. */
export function desktopAgents(scripts: string): AgentSpec[] {
  const claudeCode = findCli("claude");
  const codexCli = findCli("codex");
  return [
    claudeCode
      ? bundled(claude(), join(scripts, "claude-agent-acp.mjs"), { CLAUDE_CODE_EXECUTABLE: claudeCode })
      : claude({ command: "claude" }),
    codexCli
      ? bundled(codex(), join(scripts, "codex-acp.mjs"), { CODEX_PATH: codexCli })
      : codex({ command: "codex" }),
    opencode({ command: findCli("opencode") ?? "opencode" }),
  ];
}
