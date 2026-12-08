import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { ZodError } from "zod";

import { RequestInput, WorkRequest } from "@/lib/request-model";
import {
  createRequest,
  getRequest,
  hasRequest,
  listRequests,
  updateRequest,
} from "@/lib/requests";
import { query } from "@/lib/db";

const valid = {
  title: "New starter laptop",
  details: "Needed by 3 November.",
  team: "operations",
  priority: "high",
} as const;

beforeEach(async () => {
  await query("delete from requests");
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

  it("shares one database through globalThis across module instances", async () => {
    const created = await createRequest(valid);
    vi.resetModules();
    const fresh = await import("@/lib/requests");
    expect(await fresh.listRequests()).toEqual([created]);
  });

  it("orders requests filed in the same instant by when they were filed", async () => {
    for (let n = 1; n <= 5; n++)
      await createRequest({ ...valid, title: `${n}` });
    expect((await listRequests()).map((r) => r.title)).toEqual([
      "5",
      "4",
      "3",
      "2",
      "1",
    ]);
  });
});

describe("getRequest and hasRequest", () => {
  it("find a stored request by id and miss an unknown one", async () => {
    const created = await createRequest(valid);
    expect(await getRequest(created.id)).toEqual(created);
    expect(await hasRequest(created.id)).toBe(true);
    const unknown = crypto.randomUUID();
    expect(await getRequest(unknown)).toBeUndefined();
    expect(await hasRequest(unknown)).toBe(false);
  });

  it("answer an id that isn't a UUID as not found", async () => {
    expect(await getRequest("not-a-request")).toBeUndefined();
    expect(await hasRequest("not-a-request")).toBe(false);
    expect(await updateRequest("not-a-request", "done")).toBeUndefined();
  });
});

describe("updateRequest", () => {
  it("sets the status and returns the stored request", async () => {
    const created = await createRequest(valid);
    const updated = await updateRequest(created.id, "in_progress");
    expect(updated).toEqual({ ...created, status: "in_progress" });
    expect(await getRequest(created.id)).toEqual(updated);
  });

  it("returns undefined for an unknown id and rejects an invalid status", async () => {
    expect(await updateRequest(crypto.randomUUID(), "done")).toBeUndefined();
    const created = await createRequest(valid);
    await expect(
      updateRequest(created.id, "archived" as never),
    ).rejects.toThrow(ZodError);
    expect((await getRequest(created.id))?.status).toBe("open");
  });
});
