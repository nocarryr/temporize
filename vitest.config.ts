import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "convex",
          include: ["convex/**/*.test.ts"],
          environment: "edge-runtime",
          server: {
            deps: {
              inline: [
                "@convex-dev/auth",
                "convex-test",
              ],
            },
          },
        },
      },
      {
        extends: true,
        resolve: {
          alias: {
            "@": path.resolve(import.meta.dirname, "apps/web/src"),
          },
        },
        test: {
          name: "web",
          include: ["apps/web/src/**/*.test.tsx"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "core",
          include: ["packages/core/src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "engine",
          include: ["packages/engine/src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "serialization",
          include: ["packages/serialization/src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "persistence",
          include: ["packages/persistence/src/**/*.test.ts"],
          environment: "node",
        },
      },
    ],
  },
});
