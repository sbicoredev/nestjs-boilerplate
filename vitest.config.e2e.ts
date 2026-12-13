import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.e2e-spec.ts"],
    alias: {
      "~": "./src",
    },
    root: "./",
    // The files share one Postgres and one Redis (and rate-limit counters /
    // cache keys live there), so they run one after another.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
  resolve: {
    alias: {
      "~": "./src",
    },
  },
  plugins: [swc.vite()],
});
