import { describe, expect, it } from "vitest";
import { z } from "zod";

import { chatModel, toChatTools } from "@/lib/chat";
import { tool } from "@/lib/tools";

describe("chatModel", () => {
  it("uses the provider's default model, or the id it is given", () => {
    const fallback = chatModel("");
    const chosen = chatModel("claude-sonnet-5-5");

    expect(typeof fallback === "object" && fallback.modelId).toBe(
      "claude-haiku-5-5",
    );
    expect(typeof chosen === "object" && chosen.modelId).toBe(
      "claude-sonnet-5-5",
    );
  });
});

describe("toChatTools", () => {
  it("keeps each tool's description, schema and run", async () => {
    const echo = tool({
      name: "echo",
      description: "Repeats the text.",
      input: z.object({ text: z.string() }),
      run: ({ text }) => text,
    });

    const tools = toChatTools([echo]);

    expect(Object.keys(tools)).toEqual(["echo"]);
    expect(tools.echo.description).toBe("Repeats the text.");
    expect(tools.echo.inputSchema).toBe(echo.input);
    const output = await tools.echo.execute?.(
      { text: "hi" },
      { toolCallId: "1", messages: [], context: {} },
    );
    expect(output).toBe("hi");
  });
});
