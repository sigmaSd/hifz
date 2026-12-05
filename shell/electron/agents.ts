// The companion's agents in the desktop app. The ACP adapters are bundled with hifz (dist/app/claude-agent-acp.mjs,
// codex-acp.mjs: a few MB) and run on Electron's own Node, so nothing needs Node installed. They don't bring
// their own Claude Code or Codex (some 800 MB): they run the user's, found where it was installed, signed in to
// their own subscription (acp-chat's `adapter` option does all that). opencode speaks ACP itself. acp-chat's
// local agent (dist/app/local-agent.mjs) runs there too, over a model served on this computer (llamatop,
// llama-server, Ollama, LM Studio).
//
// One not found is offered as not installed, and the chat panel links where to get it (acp-chat).

import { claude, codex, local, opencode, type AgentSpec } from "@sigmasd/acp-chat";
import { join } from "node:path";

/** Electron as Node, for the tool servers (src/server/setup.ts ToolCommand). */
export const AS_NODE = { ELECTRON_RUN_AS_NODE: "1" };

/** The agents, looked for now: `scripts` is the folder of the bundled adapters. */
export function desktopAgents(scripts: string): AgentSpec[] {
  const node = process.execPath;
  return [
    claude({ adapter: join(scripts, "claude-agent-acp.mjs"), node }),
    codex({ adapter: join(scripts, "codex-acp.mjs"), node }),
    opencode(),
    local({ adapter: join(scripts, "local-agent.mjs"), node }),
  ];
}
