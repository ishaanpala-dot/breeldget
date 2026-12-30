import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Domain rules must stay usable by the UI, the API and a future render worker.
    files: ["src/features/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["react", "react-dom", "next", "next/*", "drizzle-orm", "better-sqlite3"],
              message: "Domain code must not depend on the UI, framework or database.",
            },
            { group: ["@/server/*", "@/lib/db/*", "@/components/*"], message: "Wrong direction." },
          ],
        },
      ],
    },
  },
  {
    // Playwright passes fixtures a callback named `use`, which is not a React hook.
    files: ["tests/e2e/**/*.ts"],
    rules: { "react-hooks/rules-of-hooks": "off" },
  },
  globalIgnores([
    ".next/**",
    "data/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
  ]),
]);
