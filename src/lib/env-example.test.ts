import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Reads the two files as text: env.ts is the only module that reads
// process.env, and .env.example is the list people copy from.
const root = new URL("../../", import.meta.url);
const envSource = readFileSync(
  fileURLToPath(new URL("src/lib/env.ts", root)),
  "utf8",
);
const envExample = readFileSync(
  fileURLToPath(new URL(".env.example", root)),
  "utf8",
);

// Every name env.ts reads: readOptional("NAME") and process.env.NAME.
function namesReadByEnv(source: string): string[] {
  const pattern = /readOptional\("([A-Z_]+)"\)|process\.env\.([A-Z_]+)/g;
  const names = new Set<string>();
  for (const match of source.matchAll(pattern)) {
    names.add(match[1] ?? match[2]);
  }
  return [...names].sort();
}

describe(".env.example and src/lib/env.ts", () => {
  it("lists every variable env.ts reads, as NAME= at the start of a line", () => {
    const names = namesReadByEnv(envSource);
    expect(names.length).toBeGreaterThan(0);

    const missing = names.filter(
      (name) => !new RegExp(`^${name}=`, "m").test(envExample),
    );
    expect(missing).toEqual([]);
  });

  it("says the spend alert goes to the operations team, not ops", () => {
    for (const [label, text] of [
      ["src/lib/env.ts", envSource],
      [".env.example", envExample],
    ] as const) {
      expect(text, label).toContain("alerts the operations team");
      expect(text, label).not.toMatch(/\bops\b/);
    }
  });
});
