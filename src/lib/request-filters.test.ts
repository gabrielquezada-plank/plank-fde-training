import { describe, expect, it } from "vitest";

import {
  parseRequestFilters,
  requestsHref,
  sortHref,
  sortOf,
} from "@/lib/request-filters";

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
    expect(parseRequestFilters({ page: "2", order: "asc" })).toEqual({});
  });

  it("reads a search, trimmed, and ignores an empty or overlong one", () => {
    expect(parseRequestFilters({ q: "  refund " })).toEqual({ q: "refund" });
    expect(parseRequestFilters({ q: "   " })).toEqual({});
    expect(parseRequestFilters({ q: "x".repeat(101) })).toEqual({});
  });

  it("reads a known sort and direction, and ignores unknown ones", () => {
    expect(parseRequestFilters({ sort: "priority", dir: "asc" })).toEqual({
      sort: "priority",
      dir: "asc",
    });
    expect(parseRequestFilters({ sort: "seq; drop table", dir: "up" })).toEqual(
      {},
    );
  });
});

describe("sortOf", () => {
  it("is newest first by default, and for an unknown sort", () => {
    expect(sortOf({})).toEqual({ column: "created", dir: "desc" });
    expect(sortOf(parseRequestFilters({ sort: "bogus", dir: "asc" }))).toEqual({
      column: "created",
      dir: "desc",
    });
  });

  it("uses a column's own direction when none is given", () => {
    expect(sortOf({ sort: "title" })).toEqual({ column: "title", dir: "asc" });
    expect(sortOf({ sort: "priority" })).toEqual({
      column: "priority",
      dir: "desc",
    });
  });
});

describe("sortHref", () => {
  it("sorts by a new column in its own direction, keeping filters and search", () => {
    expect(sortHref({ team: "finance", q: "refund" }, "title")).toBe(
      "/requests?team=finance&q=refund&sort=title&dir=asc",
    );
  });

  it("reverses the active column", () => {
    expect(sortHref({ sort: "title", dir: "asc" }, "title")).toBe(
      "/requests?sort=title&dir=desc",
    );
    expect(sortHref({}, "created")).toBe("/requests?sort=created&dir=asc");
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

  it("keeps the search and a chosen sort, and leaves out the default sort", () => {
    expect(
      requestsHref({ status: "open", q: "vpn", sort: "team", dir: "desc" }),
    ).toBe("/requests?status=open&q=vpn&sort=team&dir=desc");
    expect(requestsHref({ sort: "created", dir: "desc" })).toBe("/requests");
  });
});
