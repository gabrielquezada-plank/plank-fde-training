import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    alias: { "@/": new URL("./src/", import.meta.url).pathname },
    // Tests run against an embedded database held in memory.
    env: { DATABASE_URL: "memory://" },
    // Each test file boots its own embedded Postgres on its first query, and
    // many boot at once, so that query can take longer than the 5s default on
    // a busy machine.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
