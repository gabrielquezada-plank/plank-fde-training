import { describe, expect, it, vi } from "vitest";

import type { Completion } from "@/lib/providers";

const calls = vi.hoisted(() => [] as Completion[]);

vi.mock("@/lib/env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/env")>()),
  GENERATE_PROVIDER: "claude-cli",
}));

vi.mock("@/lib/claude-cli", () => ({
  claudeCli: () => ({
    name: "claude-cli",
    models: [{ id: "claude-haiku-5-5" }],
    async stream(
      completion: Completion,
      events: { text(delta: string): void },
    ) {
      calls.push(completion);
      events.text('{"op":"add","path":"/root",');
      events.text('"value":"page"}\n');
      return { inputTokens: 1, outputTokens: 1 };
    },
  }),
}));

vi.mock("@/lib/chat", () => ({
  chatModel: () => {
    throw new Error(
      "The API model must not be used with GENERATE_PROVIDER=claude-cli",
    );
  },
}));

const { POST } = await import("@/app/api/generate/route");

describe("POST /api/generate with GENERATE_PROVIDER=claude-cli", () => {
  it("writes the page through the Claude CLI, with the same instructions", async () => {
    const response = await POST(
      new Request("http://localhost/api/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "An operations dashboard" }),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(
      '{"op":"add","path":"/root","value":"page"}\n',
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe("claude-haiku-5-5");
    expect(calls[0].system).toContain("never invent figures");
    expect(calls[0].messages).toEqual([
      { role: "user", content: "An operations dashboard" },
    ]);
  });
});
