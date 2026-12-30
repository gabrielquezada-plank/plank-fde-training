import { describe, expect, it } from "vitest";

import { z } from "zod";

import { actingAs } from "@/lib/fixtures/acting-as";
import { notebook, researchTools } from "@/lib/frameworks/tools";
import { githubTools } from "@/lib/github";
import { investigationTools, type Run } from "@/lib/investigate";
import { tool } from "@/lib/tool";
import { calculator, runTool, toolsFor } from "@/lib/tools";

const names = (tools: { name: string }[]) => tools.map((t) => t.name);

describe("toolsFor", () => {
  const ticketTools = githubTools(async () => {
    throw new Error("No tool here reaches GitHub.");
  }, "fieldstone/tickets");
  const PUBLIC = [
    "find",
    "ls",
    "cat",
    "grep",
    "calculator",
    "read_url",
    "hand_off",
  ];

  it("gives the public the least: no notes, web search or tickets", () => {
    const tools = toolsFor(undefined, "brave-key", ticketTools);
    expect(names(tools)).toEqual(PUBLIC);
    expect(tools.every((t) => t.access === "public")).toBe(true);
  });

  it("gives a viewer what reads, and an agent or admin what writes too", () => {
    const reads = [...PUBLIC, "web_search", "find_ticket", "find_contact"];
    expect(names(toolsFor("viewer", "brave-key", ticketTools))).toEqual(reads);
    for (const role of ["agent", "admin"] as const) {
      expect(names(toolsFor(role, "brave-key", ticketTools)).sort()).toEqual(
        [...reads, "save_note", "file_ticket", "comment_on_ticket"].sort(),
      );
    }
  });

  it("leaves out web search and tickets when they aren't set up", () => {
    expect(names(toolsFor("agent", undefined, []))).toEqual([
      ...PUBLIC,
      "save_note",
    ]);
  });

  it("describes when to call each tool", () => {
    for (const tool of toolsFor("agent", "brave-key", [])) {
      expect(tool.description).toMatch(/Call it/);
    }
    expect(calculator.description).toMatch(/any calculation/);
  });

  it("checks the role inside each tool, whoever was offered it, and refuses without one", async () => {
    const everything = [
      ...toolsFor("admin", "brave-key", ticketTools),
      ...investigationTools(
        { model: "x", findings: [], spend: () => {} } as Run,
        { braveKey: "brave-key", browser: async () => ({}) as never },
      ),
      ...researchTools(notebook(), { braveKey: "" }),
    ];
    const below = {
      viewer: undefined,
      agent: "viewer",
      admin: "agent",
    } as const;
    let refused = 0;
    for (const tool of everything) {
      if (tool.access === "public") continue;
      const [asLower] = actingAs(below[tool.access], [tool]);
      // {} is no tool's valid input: the refusal comes before it is read.
      for (const run of [tool.run, asLower.run]) {
        await expect(run({}), tool.name).rejects.toThrow(
          `${tool.name} needs the ${tool.access} role`,
        );
      }
      refused++;
    }
    expect(refused).toBeGreaterThan(15);
  });
});

describe("tool()", () => {
  it("parses its input, so the schema's checks and defaults apply to every caller", async () => {
    expect(await calculator.run({ expression: "1234 * 5678" })).toBe("7006652");
    await expect(calculator.run({ expression: 4 })).rejects.toThrow();
    const withDefault = tool({
      name: "echo",
      access: "public",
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
