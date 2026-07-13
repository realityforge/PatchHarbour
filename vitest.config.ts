import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    exclude: [
      "tests/e2e/**",
      "tests/extension-smoke/**",
      "scripts/**",
      "node_modules/**",
      "dist/**",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: [
        "src/content/discovery.ts",
        "src/domain/operation.ts",
        "src/domain/pattern.ts",
        "src/domain/pull-request-route.ts",
        "src/domain/saved-pattern.ts",
        "src/github/adapter.ts",
      ],
      thresholds: {
        branches: 85,
        functions: 85,
        lines: 85,
        statements: 85,
        "src/github/adapter.ts": {
          branches: 85,
          functions: 85,
          lines: 85,
          statements: 85,
        },
      },
    },
  },
});
