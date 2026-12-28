import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    alias: { "@/": new URL("./src/", import.meta.url).pathname },
    // Live tests call the real API; they run only with pnpm test:live.
    exclude: [...configDefaults.exclude, "**/*.live.test.ts"],
    // Tests run against an embedded database held in memory.
    // A high rate limit, so route tests never trip it; the limiter's own
    // tests pass their limit.
    env: {
      DATABASE_URL: "memory://",
      RATE_LIMIT_PER_HOUR: "10000",
      // Any 32 bytes: it seals only made-up tokens, in memory.
      SECRETS_KEY: Buffer.alloc(32, "test").toString("base64"),
      // next.config.ts's authInterrupts, which a build would set.
      __NEXT_EXPERIMENTAL_AUTH_INTERRUPTS: "true",
    },
    // Each test file boots its own embedded Postgres on its first query, and
    // many boot at once, so that query can take longer than the 5s default on
    // a busy machine.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
