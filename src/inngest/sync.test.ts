import { InngestTestEngine } from "@inngest/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeGitHub, fakeIssue } from "@/lib/fake-github";
import type { McpConnection } from "@/lib/mcp";

const github = vi.hoisted(() => ({
  enabled: false,
  connect: vi.fn<() => Promise<McpConnection>>(),
}));
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  GITHUB_REPO: "fieldstone/tickets",
}));
vi.mock("@/lib/github", () => ({
  githubEnabled: () => github.enabled,
  githubConnect: github.connect,
}));

const { reconcile, sync } = await import("@/inngest/sync");
const { query } = await import("@/lib/db");
const { saveDocument } = await import("@/lib/documents");
const { createRequest } = await import("@/lib/requests");

const REPO = "fieldstone/tickets";

const runSync = () =>
  new InngestTestEngine({ function: sync }).execute({
    events: [{ name: "tickets/sync-requested", data: { by: "test" } }] as never,
  });
const runReconcile = () =>
  new InngestTestEngine({ function: reconcile }).execute({
    events: [
      { name: "tickets/reconcile-requested", data: { by: "test" } },
    ] as never,
  });

beforeEach(async () => {
  github.enabled = false;
  github.connect.mockReset();
  await query("delete from requests");
  await query("delete from tickets");
  await query("delete from contacts");
  await query("delete from syncs");
  await query("delete from sync_log");
});

/** A request with a document whose sender has an email. */
async function seed() {
  const request = await createRequest({
    title: "Short delivery",
    details: "Two cartons missing.",
    team: "finance",
  });
  await saveDocument({
    requestId: request.id,
    type: "email",
    name: "mail.txt",
    data: { from: "Dana <dana@brightline.example>" },
    confidence: {},
    review: [],
    path: null,
  });
  await query("delete from contacts");
  return request;
}

describe("sync", () => {
  it("maps the requests and the senders without a ticketing system", async () => {
    const request = await seed();

    const { result, ctx } = await runSync();

    expect(ctx.step.run.mock.calls.map(([id]) => id)).toEqual([
      "pull",
      "requests",
      "contacts",
    ]);
    expect(result).toEqual({ pulled: null, requests: 1, contacts: 1 });
    expect(github.connect).not.toHaveBeenCalled();
    expect(await query("select id, team from tickets")).toEqual([
      { id: `workbot#${request.id}`, team: "finance" },
    ]);
    expect(await query("select id from contacts")).toEqual([
      { id: "document#dana@brightline.example" },
    ]);
  });

  it("pulls the issues read-only first when there is one", async () => {
    github.enabled = true;
    const fake = fakeGitHub(REPO, [fakeIssue(7, "2026-12-22T10:00:00Z")]);
    github.connect.mockImplementation(fake.connect);
    await seed();

    const { result } = await runSync();

    expect(result).toMatchObject({
      pulled: { since: null, count: 1, missed: 0, gone: 0 },
      requests: 1,
    });
    expect(github.connect).toHaveBeenCalledWith({ readOnly: true });
    expect(await query("select count(*)::int as n from tickets")).toEqual([
      { n: 2 },
    ]);
  });
});

describe("reconcile", () => {
  it("does nothing without a ticketing system", async () => {
    const { result } = await runReconcile();

    expect(result).toBeNull();
  });

  it("logs a change the copy missed and drops an issue that vanished", async () => {
    github.enabled = true;
    const issues = [
      fakeIssue(1, "2026-12-20T10:00:00Z"),
      fakeIssue(2, "2026-12-21T10:00:00Z", { state: "CLOSED" }),
      fakeIssue(3, "2026-12-21T11:00:00Z"),
    ];
    const fake = fakeGitHub(REPO, issues);
    github.connect.mockImplementation(fake.connect);
    await runSync();
    // Behind the copy's back: issue 1 changes, issue 3 is deleted.
    issues[0] = fakeIssue(1, "2026-12-22T09:00:00Z", { title: "Changed" });
    issues.splice(2, 1);
    fake.calls.length = 0;

    const { result } = await runReconcile();

    expect(result).toMatchObject({ count: 2, missed: 1, gone: 1 });
    // The last pull's record stays the 15-minute pull's.
    expect(await query("select count from syncs")).toEqual([{ count: 3 }]);
    // Open and closed, each asked for by name.
    expect(
      fake.calls
        .filter((c) => c.tool === "list_issues")
        .map((c) => (c.args as { state?: string }).state),
    ).toEqual(["OPEN", "CLOSED"]);
    expect(await query("select id, title from tickets order by id")).toEqual([
      { id: `github#${REPO}#1`, title: "Changed" },
      { id: `github#${REPO}#2`, title: "Ticket 2" },
    ]);
    expect(
      await query(
        "select path, ticket_id, lag_seconds from sync_log order by path",
      ),
    ).toEqual([
      { path: "gone", ticket_id: `github#${REPO}#3`, lag_seconds: null },
      { path: "missed", ticket_id: `github#${REPO}#1`, lag_seconds: null },
    ]);
  });
});
