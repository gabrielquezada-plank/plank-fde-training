import { describe, expect, it, vi } from "vitest";

import { LIVE_PROVIDER } from "@/lib/env";
import { listMemories } from "@/lib/memory";

const visitor = vi.hoisted(() => `live-${Date.now()}`);
const pending = vi.hoisted(() => [] as Promise<unknown>[]);

vi.mock("@/lib/visitor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/visitor")>()),
  visitorId: async () => visitor,
}));
// after() runs its callback once the response is sent; here, straight away.
vi.mock("next/server", () => ({
  after: (callback: () => Promise<unknown>) => pending.push(callback()),
}));

const { POST } = await import("@/app/api/chat/route");

// A real reply and a real extraction, on the API key: pnpm test:live:api.
describe("POST /api/chat memory live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "stores at least one memory after a real reply",
    async () => {
      const response = await POST(
        new Request("http://localhost/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            id: "live-memory",
            messages: [
              {
                id: "m1",
                role: "user",
                parts: [
                  {
                    type: "text",
                    text: "I run the support team, and I want short answers. Just say OK.",
                  },
                ],
              },
            ],
          }),
        }),
      );
      expect(response.status).toBe(200);
      await response.text();
      await Promise.all(pending);

      const memories = await listMemories(visitor);
      console.log("memories:", JSON.stringify(memories.map((m) => m.text)));
      expect(memories.length).toBeGreaterThan(0);
    },
  );
});
