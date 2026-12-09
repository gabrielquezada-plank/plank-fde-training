import { describe, expect, it } from "vitest";

import { SYSTEM_PROMPT } from "@/lib/system-prompt";

describe("SYSTEM_PROMPT", () => {
  it("stays under 200 words", () => {
    expect(SYSTEM_PROMPT.split(/\s+/).filter(Boolean).length).toBeLessThan(200);
  });

  it("has its 4 parts: who WorkBot is, sources, safety and style", () => {
    expect(SYSTEM_PROMPT).toMatch(/^You are WorkBot/);
    for (const part of ["Sources.", "Safety.", "Style."]) {
      expect(SYSTEM_PROMPT).toContain(part);
    }
  });
});
