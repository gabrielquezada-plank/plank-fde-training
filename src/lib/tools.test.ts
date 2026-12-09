import { describe, expect, it } from "vitest";

import { calculator, registry, runTool } from "@/lib/tools";

describe("registry", () => {
  it("holds calculator, read_url and save_note without a Brave key", () => {
    expect(registry(undefined).map((t) => t.name)).toEqual([
      "calculator",
      "read_url",
      "save_note",
    ]);
  });

  it("adds web_search when a Brave key is set", () => {
    expect(registry("brave-key").map((t) => t.name)).toContain("web_search");
  });

  it("describes when to call each tool", () => {
    for (const tool of registry("brave-key")) {
      expect(tool.description).toMatch(/Call it/);
    }
    expect(calculator.description).toMatch(/any calculation/);
  });
});

describe("tool()", () => {
  it("runs with input parsed by its schema", async () => {
    const input = calculator.input.parse({ expression: "1234 * 5678" });
    expect(await calculator.run(input)).toBe("7006652");
    expect(calculator.input.safeParse({ expression: 4 }).success).toBe(false);
  });
});

describe("runTool", () => {
  it("parses the input with the tool's schema before running it", async () => {
    expect(
      await runTool([calculator], "calculator", { expression: "2 ^ 10" }),
    ).toEqual({
      name: "calculator",
      input: { expression: "2 ^ 10" },
      result: "1024",
      isError: false,
    });
    expect(
      await runTool([calculator], "calculator", { expression: 2 }),
    ).toMatchObject({
      isError: true,
      result: expect.stringMatching(/^Invalid input/),
    });
  });
});
