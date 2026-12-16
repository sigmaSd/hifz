// In the Android app (shell/android/main.ts): which of the reader's computers its companion and its library come
// from, over Tailscale: llamatop's models, Claude, Codex and opencode through Llama Chat's gateway, and the books
// from Hifz there. Until it's set, the companion's sheet starts with a box to type the computer's name; once
// set, a line says which, with a button to change it. The server keeps it once llamatop or the gateway answers.
//
// Off Android, /android/companion isn't there, and nothing is shown.

import { t } from "./i18n.ts";

/** Where the companion is in the Android app: its computer's address, or null until it's set; null off Android. */
export async function androidState(): Promise<{ url: string | null } | null> {
  const res = await fetch("/android/companion").catch(() => null);
  if (!res?.ok) return null;
  return (await res.json()) as { url: string | null };
}

/** The chat panel's words that differ on the phone: no keys to send with, and no agent to install on it. */
export function androidWords({ url }: { url: string | null }) {
  return {
    placeholder: t("companionPlaceholder"),
    noAgent: url ? t("companionNoAnswer", { host: new URL(url).hostname }) : t("companionNoComputer"),
  };
}

/** In the Android app (`state` from androidState): the setup put at the top of `pane`, the companion's. */
export function androidCompanion(pane: HTMLElement, { url }: { url: string | null }) {
  const box = document.createElement("div");
  box.className = "companion-setup";
  pane.querySelector(".sheet-grip")?.after(box);
  if (url) shown(box, url);
  else form(box);
}

/** Which computer the companion is on, and a button to change it. */
function shown(box: HTMLElement, url: string) {
  const line = document.createElement("p");
  line.className = "companion-from";
  line.textContent = t("companionFrom", { host: new URL(url).hostname });
  const change = document.createElement("button");
  change.textContent = t("companionChange");
  change.addEventListener("click", () => form(box, new URL(url).hostname));
  line.append(" ", change);
  box.replaceChildren(line);
}

/** The box for the computer's name; kept once llamatop or the gateway answers there, and the page starts again with it. */
function form(box: HTMLElement, value = "") {
  const title = document.createElement("strong");
  title.textContent = t("companionSetupTitle");
  const hint = document.createElement("p");
  hint.textContent = t("companionSetupHint");
  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  input.placeholder = "pc";
  input.autocapitalize = "none";
  input.spellcheck = false;
  input.dir = "ltr";
  const connect = document.createElement("button");
  connect.type = "submit";
  connect.className = "primary";
  connect.textContent = t("companionConnect");
  const status = document.createElement("p");
  status.className = "companion-status";
  status.setAttribute("role", "status");
  const row = document.createElement("div");
  row.className = "companion-row";
  row.append(input, connect);
  const el = document.createElement("form");
  el.append(title, hint, row, status);
  el.addEventListener("submit", async (event) => {
    event.preventDefault();
    connect.disabled = true;
    status.textContent = t("companionChecking");
    const res = await fetch("/android/companion", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: input.value }),
    }).catch(() => null);
    const answer = (await res?.json().catch(() => null)) as { url?: string; error?: string } | null;
    if (res?.ok && answer?.url) {
      shown(box, answer.url);
      // the server starts the companion afresh when its config changes (it looks every 1.5 s): then the page
      setTimeout(() => location.reload(), 2000);
      return;
    }
    connect.disabled = false;
    status.textContent =
      answer?.error === "unreachable" && answer.url
        ? t("companionUnreachable", { address: answer.url })
        : t("companionBadAddress");
  });
  box.replaceChildren(el);
}
