import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    alias: { "@/": new URL("./src/", import.meta.url).pathname },
    // Tests run against an embedded database held in memory.
    env: { DATABASE_URL: "memory://" },
  },
});
