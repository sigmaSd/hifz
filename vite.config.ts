// The whole toolchain, through Vite+ (`vp`):
//   vp build   the page (app/ui/index.html and its scripts) → app/ui/dist/ (served by src/server/hifz.ts)
//   vp pack    the desktop app's main process, and what it runs as processes of their own (the tool servers,
//              the agents' adapters) → dist/app/, one file each with their dependencies in (the package
//              carries no node_modules but dictation's: tools/speech-modules.ts)
//   vp dev     the page alone from its sources (no companion: that needs `pnpm start`)
//   vp check   format (Oxfmt), lint (Oxlint) and type-check (TypeScript 7) — at commit (.vite-hooks/pre-commit)
//   vp lint    lint and type-check, no formatting: while editing
//   vp test    the tests (Vitest), tests/*.test.ts

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";

const ui = fileURLToPath(new URL("./app/ui/", import.meta.url));
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

export default defineConfig({
  root: ui,
  base: "/",
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2023",
    // fonts stay files: the page's CSP has font-src 'self', which refuses one inlined as a data: URL (the
    // books' page brackets, under Vite's 4 KB limit)
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
  },

  pack: {
    entry: {
      electron: "shell/electron/main.ts",
      // the Android app's (nodeapk: package.json)
      android: "shell/android/main.ts",
      "chat-tools": "app/chat-tools.ts",
      "shamela-tools": "app/shamela-tools.ts",
      // the library's lookup table, built when it's set up from the app (src/library-setup.ts)
      "shamela-meta": "app/shamela-meta.ts",
      // the library's original text, fetched when asked (src/library-original.ts)
      "shamela-original": "app/shamela-original.ts",
      // the adapters, run on the user's own claude and codex (shell/electron/agents.ts)
      "claude-agent-acp": "node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js",
      "codex-acp": "node_modules/@agentclientprotocol/codex-acp/dist/index.js",
      // acp-chat's local agent, for a model served on this computer
      "local-agent": "node_modules/@sigmasd/acp-chat/dist/local-agent.mjs",
    },
    outDir: "dist/app",
    format: "esm",
    platform: "node",
    target: "node24",
    clean: true,
    dts: false,
    deps: { alwaysBundle: [/.*/], neverBundle: ["electron"], onlyBundle: false },
  },

  fmt: {
    printWidth: 110,
    ignorePatterns: [
      "app/ui/dist/**",
      "app/ui/public/quran/**",
      "dist/**",
      "data/**",
      "local/**",
      // nodeapk and node-android, submodules (the APK is built from their sources, as F-Droid builds it)
      "vendor/**",
      // the .po files go to Poedit and Weblate as they write them
      "locales/**",
      "pnpm-lock.yaml",
      "*.md",
    ],
  },
  lint: {
    ignorePatterns: [
      "app/ui/dist/**",
      "app/ui/public/quran/**",
      "dist/**",
      "data/**",
      "local/**",
      "vendor/**",
    ],
    options: { typeAware: true, typeCheck: true },
    rules: {
      // deliberate here: the page starts work it doesn't wait for (each catches and shows its own errors)
      "typescript/no-floating-promises": "off",
      "typescript/no-base-to-string": "off",
      "typescript/restrict-template-expressions": "off",
      // deliberate here: [...text] walks code points
      "typescript/no-misused-spread": "off",
      "unicorn/no-useless-spread": "off",
    },
    overrides: [{ files: ["tests/**"], rules: { "typescript/require-array-sort-compare": "off" } }],
  },
  // formatted, linted and type-checked when committed (.vite-hooks/pre-commit), not while editing
  staged: { "*": "vp check --fix" },
  test: {
    root: fileURLToPath(new URL(".", import.meta.url)),
    include: ["tests/*.test.ts"],
  },
});
