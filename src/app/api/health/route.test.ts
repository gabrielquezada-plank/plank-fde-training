import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/health/route";
import * as db from "@/lib/db";

// connection() only works inside a request; outside one it has nothing to wait for.
vi.mock("next/server", () => ({ connection: async () => {} }));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/health", () => {
  // The tests use the in-memory database, so this checks the report's shape.
  // Open /api/health after a deploy to check the real database.
  it("reports ok with the commit and the database", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      commit: expect.any(String),
      database: "ok",
    });
  });

  it("answers 503 when the database is unreachable", async () => {
    vi.spyOn(db, "query").mockRejectedValue(new Error("connection refused"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "error",
      commit: expect.any(String),
      database: "unreachable",
    });
  });
});
