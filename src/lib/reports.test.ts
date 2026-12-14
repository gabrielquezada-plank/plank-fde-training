import { beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { latestReport, saveReport } from "@/lib/reports";
import { createRequest, deleteRequest } from "@/lib/requests";

const FINDINGS = [
  {
    text: "Vendor setup must be complete before the first order.",
    source: "policies/vendor-onboarding#what-finance-needs",
  },
  {
    text: "The store lists shredding.",
    source:
      "https://locations.theupsstore.com/ca/san-francisco/2443-fillmore-st",
  },
];

const request = () =>
  createRequest({
    title: "Set up a shredding vendor",
    details: "What do we need before the first order?",
    team: "operations",
    priority: "normal",
  });

beforeEach(async () => {
  await query("delete from reports");
  await query("delete from requests");
});

describe("reports", () => {
  it("returns the latest report, with its findings parsed", async () => {
    const { id } = await request();
    await saveReport({
      requestId: id,
      report: "First report.",
      findings: [FINDINGS[0]],
      dollars: 0.004,
    });
    await query(
      "update reports set created_at = created_at - interval '1 hour'",
    );
    await saveReport({
      requestId: id,
      report: "Second report [Source 1].",
      findings: FINDINGS,
      dollars: 0.006,
    });

    const latest = await latestReport(id);

    expect(latest).toMatchObject({
      requestId: id,
      report: "Second report [Source 1].",
      findings: FINDINGS,
      dollars: 0.006,
    });
    expect(latest?.findings.length).toBe(2);
    expect(new Date(latest!.createdAt).toString()).not.toBe("Invalid Date");
  });

  it("stores the findings as a JSON array, not as a string", async () => {
    const { id } = await request();
    await saveReport({
      requestId: id,
      report: "R.",
      findings: FINDINGS,
      dollars: 0,
    });
    const [row] = await query<{ kind: string; n: number }>(
      `select jsonb_typeof(findings) as kind,
              jsonb_array_length(findings) as n
       from reports`,
    );
    expect(row).toEqual({ kind: "array", n: 2 });
  });

  it("returns nothing for a request with no report", async () => {
    const { id } = await request();
    expect(await latestReport(id)).toBeUndefined();
  });

  it("keeps each request's reports apart, and deletes them with the request", async () => {
    const a = await request();
    const b = await request();
    await saveReport({
      requestId: a.id,
      report: "About A.",
      findings: [],
      dollars: 0,
    });
    expect(await latestReport(b.id)).toBeUndefined();

    await deleteRequest(a.id);
    const [{ count }] = await query<{ count: number }>(
      "select count(*)::int as count from reports",
    );
    expect(count).toBe(0);
  });
});
