import { describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/generate/route";
import { LIVE_PROVIDER } from "@/lib/env";
import { createRequest } from "@/lib/requests";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn("agent"),
);

// The route calls the API through the AI SDK, which the Claude Code CLI
// cannot stand in for, so this runs only on the API key, on the generate
// task's route, Haiku (the live config ignores ROUTES): `pnpm test:live:api`.
describe("POST /api/generate live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic")(
    "streams a dashboard with a root, a chart or table, and a real request",
    async () => {
      const title = `Live dashboard check ${Date.now()}`;
      await createRequest({
        title,
        details: "Created by the generate route's live test.",
        team: "operations",
        priority: "high",
      });

      const response = await POST(
        new Request("http://localhost/api/generate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            prompt:
              "An operations dashboard: requests by team as a bar chart, and the latest requests in a table",
          }),
        }),
      );

      expect(response.status).toBe(200);
      const text = await response.text();
      const patches = text
        .split("\n")
        .filter((line) => line.trim().startsWith("{"))
        .map((line) => JSON.parse(line));
      console.log(
        `patches: ${patches.length}, first: ${JSON.stringify(patches[0])}`,
      );
      expect(patches.some((p) => p.path === "/root")).toBe(true);
      expect(text).toMatch(/"type":"(BarChart|PieChart|LineChart|Table)"/);
      expect(text).toContain(title);
    },
  );
});
