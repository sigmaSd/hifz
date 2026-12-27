// The whole toolchain, through Vite+ (`vp`):
//   vp build   the page (app/ui/index.html and its scripts) → app/ui/dist/ (served by src/server/hifz.ts)
//   vp pack    the desktop app's main process, and what it runs as processes of their own (the tool servers,
//              the agents' adapters) → dist/app/, and the Android app's → dist/android/, one file each with
//              their dependencies in (the package
//              carries no node_modules but dictation's: tools/speech-modules.ts)
//   vp dev     the page alone from its sources (no companion: that needs `pnpm start`)
//   vp check   format (Oxfmt), lint (Oxlint) and type-check (TypeScript 7) — at commit (.vite-hooks/pre-commit)
//   vp lint    lint and type-check, no formatting: while editing
//   vp test    the tests (Vitest), tests/*.test.ts

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";
import type { UserConfig as PackUserConfig } from "vite-plus/pack";

const ui = fileURLToPath(new URL("./app/ui/", import.meta.url));
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

/** How the Node entry points are packed. */
const packed: PackUserConfig = {
  format: "esm",
  platform: "node",
  target: "node24",
  clean: true,
  dts: false,
  deps: { alwaysBundle: [/.*/], neverBundle: ["electron"], onlyBundle: false },
};
/** The companion's processes, on the desktop and on the phone. */
const tools = {
  "chat-tools": "app/chat-tools.ts",
  "shamela-tools": "app/shamela-tools.ts",
  // acp-chat's local agent, for a model served on this computer (or, from the phone, on the user's)
  "local-agent": "node_modules/@sigmasd/acp-chat/dist/local-agent.mjs",
};

export default defineConfig({
  root: ui,
  base: "/",
  define: { __APP_VERSION__: JSON.stringify(version) },
  // Tilawa (app/ui/tilawa-worker.ts) asks for ONNX Runtime with everything (WebGPU too, 25 MB): its plain build
  // is enough, and is loaded from where tools/build-data.ts puts it
  resolve: {
    alias: [
      {
        find: "onnxruntime-web/all",
        replacement: fileURLToPath(
          new URL("./node_modules/onnxruntime-web/dist/ort.wasm.min.mjs", import.meta.url),
        ),
      },
    ],
  },
  worker: { format: "es" },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2023",
    // fonts stay files: the page's CSP has font-src 'self', which refuses one inlined as a data: URL (the
    // books' page brackets, under Vite's 4 KB limit)
    assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined),
  },

  pack: [
    {
      ...packed,
      entry: {
        electron: "shell/electron/main.ts",
        ...tools,
        // the library's lookup table, built when it's set up from the app (src/library-setup.ts)
        "shamela-meta": "app/shamela-meta.ts",
        // the library's original text, fetched when asked (src/library-original.ts)
        "shamela-original": "app/shamela-original.ts",
        // the adapters, run on the user's own claude and codex (shell/electron/agents.ts)
        "claude-agent-acp": "node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js",
        "codex-acp": "node_modules/@agentclientprotocol/codex-acp/dist/index.js",
      },
      outDir: "dist/app",
    },
    // the Android app's (nodeapk: package.json), apart: the APK carries nothing a phone doesn't run
    { ...packed, entry: { android: "shell/android/main.ts", ...tools }, outDir: "dist/android" },
  ],

  fmt: {
    printWidth: 110,
    ignorePatterns: [
      "app/ui/dist/**",
      "app/ui/public/quran/**",
      "app/ui/public/recitations/**",
      "app/ui/public/tilawa/**",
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
      "app/ui/public/recitations/**",
      "app/ui/public/tilawa/**",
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
