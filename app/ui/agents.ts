// When no agent is installed, the chat can't start, and acp-chat's panel says only that. This says what to
// install, above the panel: the agents' own programs (the desktop app brings their adapters and runs them on
// these: shell/electron/agents.ts). Links open in the system's browser (the desktop app) or a new tab.

import { t } from "./i18n.ts";

const AGENTS = [
  { name: "Claude Code", href: "https://github.com/anthropics/claude-code" },
  { name: "Codex", href: "https://github.com/openai/codex" },
  { name: "opencode", href: "https://opencode.ai" },
];

/** Shows `note` with the agents to install, when the chat's server has none (else leaves it hidden). */
export async function agentsNote(note: HTMLElement): Promise<void> {
  let agents: { available: boolean }[];
  try {
    const response = await fetch("/chat/agents");
    if (!response.ok) return;
    ({ agents } = (await response.json()) as { agents: { available: boolean }[] });
  } catch {
    return; // the panel says the chat isn't available
  }
  if (agents.some((agent) => agent.available)) return;
  const intro = document.createElement("p");
  intro.textContent = t("noAgent");
  const list = document.createElement("p");
  list.className = "agents-links";
  for (const { name, href } of AGENTS) {
    const link = document.createElement("a");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = name;
    link.dir = "ltr";
    list.append(link);
  }
  const then = document.createElement("p");
  then.textContent = t("noAgentThen");
  note.replaceChildren(intro, list, then);
  note.hidden = false;
}
