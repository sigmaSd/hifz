// The whole toolchain, through Vite+ (`vp`):
//   vp build   the page (app/ui/index.html and its scripts) → app/ui/dist/ (served by app/serve.ts)
//   vp dev     the page alone from its sources (no companion: that needs `pnpm start`)
//   vp check   format (Oxfmt), lint (Oxlint) and type-check (TypeScript 7) — at commit (.vite-hooks/pre-commit)
//   vp lint    lint and type-check, no formatting: while editing
//   vp test    the tests (Vitest), tests/*.test.ts

import { readFileSync } from "node:fs";
import { defineConfig } from "vite-plus";

const ui = new URL("./app/ui/", import.meta.url).pathname;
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
  },

  fmt: {
    printWidth: 110,
    ignorePatterns: [
      "app/ui/dist/**",
      "app/ui/public/quran/**",
      "dist/**",
      "data/**",
      "local/**",
      // the .po files go to Poedit and Weblate as they write them
      "locales/**",
      "pnpm-lock.yaml",
      "*.md",
    ],
  },
  lint: {
    ignorePatterns: ["app/ui/dist/**", "app/ui/public/quran/**", "dist/**", "data/**", "local/**"],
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
    root: new URL(".", import.meta.url).pathname,
    include: ["tests/*.test.ts"],
  },
});
