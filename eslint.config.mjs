import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Recipe Fren was extracted without a lint config; its files are kept as-is.
    "recipe/**",
    "tailwind.config.js",
    // Vendored pdf.js worker (copied from pdfjs-dist, not our source).
    "public/pdf.worker.mjs",
  ]),
]);

export default eslintConfig;
