// In the Android app (shell/android/main.ts): which of the reader's computers its companion and its library come
// from, over Tailscale: llamatop's models, Claude, Codex and opencode through Llama Chat's gateway, and the books
// from Hifz there, or on another of them. Until the companion's is set, its sheet starts with a box to type the
// computer's name; once set, a line says which, and which the books come from, each with a button to change it.
// The server keeps a computer once what's asked of it answers there.
//
// Off Android, /android/companion isn't there, and nothing is shown.

import { t } from "./i18n.ts";

/** The companion's computer, or null until it's set; the books' own, or null when they come from the same. */
type Computers = {
  url: string | null;
  books: string | null;
  /** The app can hand a text to another one. */
  share?: boolean;
};

/** Where the companion and the books are in the Android app; null off Android. */
export async function androidState(): Promise<Computers | null> {
  const res = await fetch("/android/companion").catch(() => null);
  if (!res?.ok) return null;
  return (await res.json()) as Computers;
}

/** Hands a text to another app on the phone, the reader choosing which. */
export async function androidShare(text: string): Promise<void> {
  const res = await fetch("/android/share", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error(`not shared: ${res.status}`);
}

/** The chat panel's words that differ on the phone: no keys to send with, and no agent to install on it. */
export function androidWords({ url }: Computers) {
  return {
    placeholder: t("companionPlaceholder"),
    noAgent: url ? t("companionNoAnswer", { host: new URL(url).hostname }) : t("companionNoComputer"),
  };
}

/** In the Android app (`state` from androidState): the setup put at the top of `pane`, the companion's. */
export function androidCompanion(pane: HTMLElement, state: Computers) {
  const box = document.createElement("div");
  box.className = "companion-setup";
  pane.querySelector(".sheet-grip")?.after(box);
  if (state.url) shown(box, state);
  else companionForm(box, state);
}

/** Which computers the companion and the books are on, each with a button to change it. */
function shown(box: HTMLElement, state: Computers) {
  const line = document.createElement("p");
  line.className = "companion-from";
  const part = (text: string, label: string, change: () => void) => {
    const span = document.createElement("span");
    const button = document.createElement("button");
    button.textContent = t("companionChange");
    button.setAttribute("aria-label", label);
    button.addEventListener("click", change);
    span.append(text, " ", button);
    line.append(span);
  };
  part(
    t("companionFrom", { host: new URL(state.url!).hostname }),
    `${t("companionChange")}: ${t("companionSetupTitle")}`,
    () => companionForm(box, state),
  );
  part(
    state.books ? t("booksFrom", { host: new URL(state.books).hostname }) : t("booksFromSame"),
    `${t("companionChange")}: ${t("booksSetupTitle")}`,
    () => booksForm(box, state),
  );
  box.replaceChildren(line);
}

/** The companion's computer: kept once llamatop or the gateway answers there. */
function companionForm(box: HTMLElement, state: Computers) {
  form(box, state, {
    title: t("companionSetupTitle"),
    hint: t("companionSetupHint"),
    value: state.url,
    placeholder: "pc",
    submit: t("companionConnect"),
    path: "/android/companion",
    failed: ({ error, url }) =>
      error === "unreachable" && url ? t("companionUnreachable", { address: url }) : t("companionBadAddress"),
  });
}

/** The books' computer: kept once Hifz there shares a library; the companion's when the box is empty. */
function booksForm(box: HTMLElement, state: Computers) {
  form(box, state, {
    title: t("booksSetupTitle"),
    hint: t("booksSetupHint"),
    value: state.books,
    placeholder: "laptop",
    submit: t("booksUse"),
    path: "/android/books",
    failed: ({ error, url }) =>
      error === "unreachable" && url
        ? t("booksUnreachable", { address: url })
        : error === "none" && url
          ? t("booksNone", { address: url })
          : t("companionBadAddress"),
  });
}

type Form = {
  title: string;
  hint: string;
  value: string | null;
  placeholder: string;
  submit: string;
  path: string;
  /** What to say when the server didn't keep it. */
  failed(answer: { error?: string; url?: string }): string;
};

/** The box for a computer's name; once the server has kept it, the page starts again with it. */
function form(box: HTMLElement, state: Computers, about: Form) {
  const title = document.createElement("strong");
  title.textContent = about.title;
  const hint = document.createElement("p");
  hint.textContent = about.hint;
  const input = document.createElement("input");
  input.type = "text";
  input.value = about.value ? new URL(about.value).hostname : "";
  input.placeholder = about.placeholder;
  input.setAttribute("aria-label", about.title);
  input.autocapitalize = "none";
  input.spellcheck = false;
  input.dir = "ltr";
  const connect = document.createElement("button");
  connect.type = "submit";
  connect.className = "primary";
  connect.textContent = about.submit;
  const status = document.createElement("p");
  status.className = "companion-status";
  status.setAttribute("role", "status");
  const row = document.createElement("div");
  row.className = "companion-row";
  row.append(input, connect);
  if (state.url) {
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = t("companionBack");
    back.addEventListener("click", () => shown(box, state));
    row.append(back);
  }
  const el = document.createElement("form");
  el.append(title, hint, row, status);
  el.addEventListener("submit", async (event) => {
    event.preventDefault();
    connect.disabled = true;
    status.textContent = t("companionChecking");
    const res = await fetch(about.path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: input.value }),
    }).catch(() => null);
    const answer = ((await res?.json().catch(() => null)) ?? {}) as Partial<Computers> & { error?: string };
    if (res?.ok) {
      shown(box, {
        url: answer.url ?? state.url,
        books: answer.books === undefined ? state.books : answer.books,
      });
      // the companion has started afresh there: the page too, once the computer's name has been seen
      setTimeout(() => location.reload(), 1000);
      return;
    }
    connect.disabled = false;
    status.textContent = about.failed({ error: answer.error, ...(answer.url ? { url: answer.url } : {}) });
  });
  box.replaceChildren(el);
}
