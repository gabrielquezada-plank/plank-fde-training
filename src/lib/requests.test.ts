import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { ZodError } from "zod";

import {
  createRequest,
  getRequest,
  hasRequest,
  listRequests,
  RequestInput,
  WorkRequest,
} from "@/lib/requests";

const valid = {
  title: "New starter laptop",
  details: "Needed by 3 November.",
  team: "operations",
  priority: "high",
} as const;

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[
    Symbol.for("workbot.requests")
  ];
});

describe("RequestInput", () => {
  it("accepts a request with a title, details, a team and a priority", () => {
    expect(RequestInput.safeParse(valid).success).toBe(true);
    expectTypeOf<WorkRequest>().toHaveProperty("team");
    expectTypeOf<WorkRequest["priority"]>().toEqualTypeOf<
      "low" | "normal" | "high"
    >();
  });

  it("rejects an unknown team or priority", () => {
    expect(RequestInput.safeParse({ ...valid, team: "design" }).success).toBe(
      false,
    );
    expect(
      RequestInput.safeParse({ ...valid, priority: "urgent" }).success,
    ).toBe(false);
  });
});

describe("createRequest", () => {
  it("trims the title and details", async () => {
    const request = await createRequest({
      ...valid,
      title: "  New starter laptop  ",
      details: "\n Needed by 3 November. \t",
    });
    expect(request.title).toBe("New starter laptop");
    expect(request.details).toBe("Needed by 3 November.");
  });

  it("rejects a title or details that is empty after trimming", async () => {
    await expect(createRequest({ ...valid, title: "   " })).rejects.toThrow(
      ZodError,
    );
    await expect(createRequest({ ...valid, details: "\n\t" })).rejects.toThrow(
      ZodError,
    );
    expect(await listRequests()).toEqual([]);
  });

  it("fills in an id, a createdAt time, status open and priority normal", async () => {
    const request = await createRequest({
      title: valid.title,
      details: valid.details,
      team: "support",
    });
    expect(request.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Number.isNaN(Date.parse(request.createdAt))).toBe(false);
    expect(request.status).toBe("open");
    expect(request.priority).toBe("normal");
    expect(WorkRequest.parse(request)).toEqual(request);
  });

  it("keeps a priority that is given", async () => {
    expect((await createRequest(valid)).priority).toBe("high");
  });
});

describe("listRequests", () => {
  it("returns every created request, newest first", async () => {
    const first = await createRequest({ ...valid, title: "First" });
    const second = await createRequest({ ...valid, title: "Second" });
    expect(await listRequests()).toEqual([second, first]);
  });

  it("shares one list through globalThis across module instances", async () => {
    const created = await createRequest(valid);
    vi.resetModules();
    const fresh = await import("@/lib/requests");
    expect(await fresh.listRequests()).toEqual([created]);
  });
});

describe("getRequest and hasRequest", () => {
  it("find a stored request by id and miss an unknown one", async () => {
    const created = await createRequest(valid);
    expect(await getRequest(created.id)).toEqual(created);
    expect(hasRequest(created.id)).toBe(true);
    expect(await getRequest("not-a-request")).toBeUndefined();
    expect(hasRequest("not-a-request")).toBe(false);
  });
});
