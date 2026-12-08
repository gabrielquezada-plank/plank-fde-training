import { describe, expect, it } from "vitest";

import {
  filterRequests,
  parseRequestFilters,
  requestsHref,
} from "@/lib/request-filters";
import type { WorkRequest } from "@/lib/request-model";

const request = (
  team: WorkRequest["team"],
  status: WorkRequest["status"],
): WorkRequest => ({
  id: crypto.randomUUID(),
  title: `${team} ${status}`,
  details: "Details.",
  team,
  priority: "normal",
  status,
  createdAt: new Date().toISOString(),
});

describe("parseRequestFilters", () => {
  it("reads a known team and status", () => {
    expect(parseRequestFilters({ team: "finance", status: "done" })).toEqual({
      team: "finance",
      status: "done",
    });
  });

  it("ignores unknown, invalid and repeated values instead of failing", () => {
    expect(parseRequestFilters({ team: "design", status: "closed" })).toEqual(
      {},
    );
    expect(parseRequestFilters({ team: ["finance", "support"] })).toEqual({});
    expect(parseRequestFilters({ team: "", status: "DONE" })).toEqual({});
  });

  it("keeps a valid filter when the other one is invalid", () => {
    expect(parseRequestFilters({ team: "support", status: "nope" })).toEqual({
      team: "support",
    });
  });

  it("ignores query keys it does not know", () => {
    expect(parseRequestFilters({ page: "2", sort: "asc" })).toEqual({});
  });
});

describe("filterRequests", () => {
  const requests = [
    request("finance", "open"),
    request("finance", "done"),
    request("support", "open"),
  ];

  it("keeps only requests that match both filters", () => {
    expect(
      filterRequests(requests, { team: "finance", status: "open" }),
    ).toEqual([requests[0]]);
  });

  it("matches on one filter when the other is unset", () => {
    expect(filterRequests(requests, { status: "open" })).toEqual([
      requests[0],
      requests[2],
    ]);
  });

  it("returns every request with no filters", () => {
    expect(filterRequests(requests, {})).toEqual(requests);
  });
});

describe("requestsHref", () => {
  it("puts set filters in the query and leaves unset ones out", () => {
    expect(requestsHref({ team: "finance", status: "in_progress" })).toBe(
      "/requests?team=finance&status=in_progress",
    );
    expect(requestsHref({ status: "done" })).toBe("/requests?status=done");
    expect(requestsHref({})).toBe("/requests");
  });
});
