import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { ZodError } from "zod";

import {
  MAX_DETAILS_LENGTH,
  MAX_TITLE_LENGTH,
  RequestInput,
  WorkRequest,
} from "@/lib/request-model";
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

describe("RequestInput size caps", () => {
  it("names the title or details when either is over its cap", () => {
    const title = RequestInput.safeParse({
      ...valid,
      title: "x".repeat(MAX_TITLE_LENGTH + 1),
    });
    expect(title.error?.issues[0].path).toEqual(["title"]);
    const details = RequestInput.safeParse({
      ...valid,
      details: "x".repeat(MAX_DETAILS_LENGTH + 1),
    });
    expect(details.error?.issues[0].path).toEqual(["details"]);
    expect(
      RequestInput.safeParse({
        ...valid,
        title: "x".repeat(MAX_TITLE_LENGTH),
        details: "x".repeat(MAX_DETAILS_LENGTH),
      }).success,
    ).toBe(true);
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

describe("listRequests with filters, search and sort", () => {
  /** Files requests in this order, then returns their titles as listed. */
  const titles = async (filters: Parameters<typeof listRequests>[0]) =>
    (await listRequests(filters)).map((r) => r.title);

  beforeEach(async () => {
    await createRequest({
      ...valid,
      title: "Badge printer",
      details: "Out of toner.",
      team: "operations",
      priority: "low",
    });
    await createRequest({
      ...valid,
      title: "Refund for order",
      details: "Customer asked twice.",
      team: "support",
      priority: "high",
    });
    const vpn = await createRequest({
      ...valid,
      title: "vpn access",
      details: "Needs a REFUND of the old licence.",
      team: "finance",
      priority: "normal",
    });
    await updateRequest(vpn.id, "done");
  });

  it("filters by team and status", async () => {
    expect(await titles({ team: "support" })).toEqual(["Refund for order"]);
    expect(await titles({ status: "done" })).toEqual(["vpn access"]);
    expect(await titles({ team: "support", status: "done" })).toEqual([]);
  });

  it("searches title and details, ignoring case", async () => {
    expect(await titles({ q: "refund" })).toEqual([
      "vpn access",
      "Refund for order",
    ]);
    expect(await titles({ q: "TONER" })).toEqual(["Badge printer"]);
  });

  it("combines a search with a filter", async () => {
    expect(await titles({ q: "refund", team: "finance" })).toEqual([
      "vpn access",
    ]);
  });

  it("treats typed wildcards and quotes as plain text", async () => {
    expect(await titles({ q: "%" })).toEqual([]);
    expect(await titles({ q: "_" })).toEqual([]);
    expect(await titles({ q: "' or '1'='1" })).toEqual([]);
    await createRequest({ ...valid, title: "Save 50% on _licences_" });
    expect(await titles({ q: "50%" })).toEqual(["Save 50% on _licences_"]);
    expect(await titles({ q: "_licences_" })).toEqual([
      "Save 50% on _licences_",
    ]);
  });

  it("sorts by title, ignoring case, either way", async () => {
    expect(await titles({ sort: "title", dir: "asc" })).toEqual([
      "Badge printer",
      "Refund for order",
      "vpn access",
    ]);
    expect(await titles({ sort: "title", dir: "desc" })).toEqual([
      "vpn access",
      "Refund for order",
      "Badge printer",
    ]);
  });

  it("sorts by team", async () => {
    expect(await titles({ sort: "team", dir: "asc" })).toEqual([
      "vpn access",
      "Badge printer",
      "Refund for order",
    ]);
  });

  it("sorts priority and status by their order, not alphabetically", async () => {
    expect(await titles({ sort: "priority", dir: "desc" })).toEqual([
      "Refund for order",
      "vpn access",
      "Badge printer",
    ]);
    expect(await titles({ sort: "priority", dir: "asc" })).toEqual([
      "Badge printer",
      "vpn access",
      "Refund for order",
    ]);
    expect((await titles({ sort: "status", dir: "desc" }))[0]).toBe(
      "vpn access",
    );
  });

  it("sorts by created date either way, newest first by default", async () => {
    const newest = ["vpn access", "Refund for order", "Badge printer"];
    expect(await titles({})).toEqual(newest);
    expect(await titles({ sort: "created", dir: "desc" })).toEqual(newest);
    expect(await titles({ sort: "created", dir: "asc" })).toEqual(
      [...newest].reverse(),
    );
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

describe("requestSummary", () => {
  it("counts by status, team and priority, with zeros, and lists the latest", async () => {
    const { requestSummary } = await import("@/lib/requests");
    await createRequest(valid);
    await createRequest({
      ...valid,
      title: "Refund",
      team: "finance",
      priority: "normal",
    });
    const last = await createRequest({
      ...valid,
      title: "Wifi",
      team: "support",
      priority: "low",
    });
    await updateRequest(last.id, "done");

    const summary = await requestSummary();

    expect(summary.total).toBe(3);
    expect(summary.byStatus).toEqual({ open: 2, in_progress: 0, done: 1 });
    expect(summary.byTeam).toEqual({ operations: 1, support: 1, finance: 1 });
    expect(summary.byPriority).toEqual({ low: 1, normal: 1, high: 1 });
    expect(summary.latest.map((r) => r.title)).toEqual([
      "Wifi",
      "Refund",
      valid.title,
    ]);
  });

  it("keeps only the 10 latest, and reports zeros when there are none", async () => {
    const { requestSummary } = await import("@/lib/requests");
    expect(await requestSummary()).toMatchObject({
      total: 0,
      byTeam: { operations: 0, support: 0, finance: 0 },
      latest: [],
    });

    for (let i = 0; i < 12; i++)
      await createRequest({ ...valid, title: `R${i}` });
    const summary = await requestSummary();
    expect(summary.total).toBe(12);
    expect(summary.latest).toHaveLength(10);
    expect(summary.latest[0].title).toBe("R11");
  });
});
