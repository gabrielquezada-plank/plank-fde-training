import { describe, expect, it } from "vitest";

import { z } from "zod";

import { tool } from "@/lib/tool";
import { calculator, customerTools, employeeTools, runTool } from "@/lib/tools";

const names = (tools: { name: string }[]) => tools.map((t) => t.name);

describe("employeeTools and customerTools", () => {
  it("gives employees the knowledge tools, calculator, page reading and notes, and web search with a Brave key", () => {
    expect(names(employeeTools(undefined))).toEqual([
      "find",
      "ls",
      "cat",
      "grep",
      "calculator",
      "read_url",
      "save_note",
    ]);
    expect(names(employeeTools("brave-key"))).toContain("web_search");
  });

  it("gives customers the knowledge tools, calculator and page reading, with no notes or web search", () => {
    expect(names(customerTools())).toEqual([
      "find",
      "ls",
      "cat",
      "grep",
      "calculator",
      "read_url",
    ]);
  });

  it("describes when to call each tool", () => {
    for (const tool of employeeTools("brave-key")) {
      expect(tool.description).toMatch(/Call it/);
    }
    expect(calculator.description).toMatch(/any calculation/);
  });
});

describe("tool()", () => {
  it("parses its input, so the schema's checks and defaults apply to every caller", async () => {
    expect(await calculator.run({ expression: "1234 * 5678" })).toBe("7006652");
    await expect(calculator.run({ expression: 4 })).rejects.toThrow();
    const withDefault = tool({
      name: "echo",
      description: "Echoes.",
      input: z.object({ word: z.string().default("hello") }),
      run: ({ word }) => word,
    });
    expect(await withDefault.run({})).toBe("hello");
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
