import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { GET } from "@/app/api/inngest/route";

describe("GET /api/inngest", () => {
  it("tells the engine which functions the app serves", async () => {
    const response = await GET(
      new NextRequest("http://localhost/api/inngest"),
      {
        params: Promise.resolve({}),
      },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      function_count: number;
      mode: string;
    };
    // No signing key in the tests: dev mode, against the dev server.
    expect(body.mode).toBe("dev");
    // The approval workflow, its failure handler (which the engine runs as a
    // function of its own), the reminders, the ticket sync, its nightly
    // reconciliation, the watch, and the phone replies with theirs.
    expect(body.function_count).toBe(9);
  });
});
