import { describe, expect, it, vi } from "vitest";

// No visitor, so this call reads and keeps no memory.
vi.mock("@/lib/visitor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/visitor")>()),
  visitorId: async () => undefined,
}));

const { POST } = await import("@/app/api/chat/route");
import { LIVE_PROVIDER } from "@/lib/env";

// The route calls the API through the AI SDK's Anthropic adapter, which the
// Claude Code CLI cannot stand in for, so this runs only on the API key:
// `pnpm test:live:api`.
describe("POST /api/chat live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "streams a calculator call for an arithmetic question",
    async () => {
      const response = await POST(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            id: "live",
            messages: [
              {
                id: "m1",
                role: "user",
                parts: [{ type: "text", text: "What is 1234 * 5678?" }],
              },
            ],
          }),
        }),
      );

      expect(response.status).toBe(200);
      const chunks = (await response.text())
        .split("\n")
        .filter((line) => line.startsWith("data: {"))
        .map((line) => JSON.parse(line.slice("data: ".length)));
      const call = chunks.find(
        (c) => c.type === "tool-input-available" && c.toolName === "calculator",
      );
      console.log("tool call:", call?.toolName, JSON.stringify(call?.input));
      expect(call).toBeDefined();
      expect(chunks).toContainEqual(
        expect.objectContaining({
          type: "tool-output-available",
          output: "7006652",
        }),
      );
    },
  );
});
