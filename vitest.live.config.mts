import { existsSync, readFileSync } from "node:fs";

import { defineConfig } from "vitest/config";

// Live tests call the real API with the key in .env.local. In CI, the secret
// comes from the environment instead, so a missing file is fine.
const envFile = new URL("./.env.local", import.meta.url);
const env: Record<string, string> = {};
for (const line of existsSync(envFile)
  ? readFileSync(envFile, "utf8").split("\n")
  : []) {
  const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (match) env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
}

export default defineConfig({
  test: {
    alias: { "@/": new URL("./src/", import.meta.url).pathname },
    include: ["src/**/*.live.test.ts"],
    // The web chat runs on the small model here: this proves the
    // integration, not the quality of the answers.
    env: { ...env, CHAT_MODEL: "claude-haiku-5-5" },
    // A turn that calls tools, from Day 7 on, can take minutes.
    testTimeout: 180_000,
  },
});
