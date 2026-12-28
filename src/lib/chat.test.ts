import { describe, expect, it } from "vitest";
import { z } from "zod";

import { toChatTools } from "@/lib/chat";
import { tool } from "@/lib/tool";

describe("toChatTools", () => {
  it("keeps each tool's description, schema and run", async () => {
    const echo = tool({
      name: "echo",
      access: "public",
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
