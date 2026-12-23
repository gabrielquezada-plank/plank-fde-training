import { beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { fakeGitHub, fakeIssue } from "@/lib/fake-github";
import { withMcp } from "@/lib/mcp";
import { findTickets, lastSync, listTickets, pullTickets } from "@/lib/tickets";

const REPO = "fieldstone/tickets";

const issue = fakeIssue;
/** The arguments of each list_issues call. */
const lists = (github: ReturnType<typeof fakeGitHub>) =>
  github.calls.filter((c) => c.tool === "list_issues").map((c) => c.args);

const pull = (github: ReturnType<typeof fakeGitHub>) =>
  withMcp(github.connect, (mcp) => pullTickets(mcp, REPO, { perPage: 2 }));

beforeEach(async () => {
  await query("delete from tickets");
  await query("delete from syncs");
  await query("delete from sync_log");
});

describe("pullTickets", () => {
  it("backfills all 3 issues over 2 pages, sending no since", async () => {
    const github = fakeGitHub(REPO, [
      issue(1, "2026-12-20T10:00:00Z", {
        labels: ["support"],
        assignees: ["dana"],
      }),
      issue(2, "2026-12-21T10:00:00Z"),
      issue(3, "2026-12-22T10:00:00Z"),
    ]);

    expect(await pull(github)).toEqual({
      since: null,
      count: 3,
      missed: 0,
      gone: 0,
    });

    expect(lists(github)).toHaveLength(2);
    expect(lists(github)[0]).toMatchObject({
      owner: "fieldstone",
      repo: "tickets",
      orderBy: "UPDATED_AT",
      direction: "ASC",
      perPage: 2,
    });
    expect(lists(github)[0]).not.toHaveProperty("since");
    expect(lists(github)[1]).toMatchObject({ after: "2" });
    const tickets = await listTickets();
    expect(tickets.map((t) => t.id)).toEqual([
      "github#fieldstone/tickets#3",
      "github#fieldstone/tickets#2",
      "github#fieldstone/tickets#1",
    ]);
    expect(tickets[2]).toEqual({
      id: "github#fieldstone/tickets#1",
      source: "github",
      key: "fieldstone/tickets#1",
      title: "Ticket 1",
      body: "Body of ticket 1",
      state: "open",
      assignee: "dana",
      labels: ["support"],
      team: "support",
      link: "https://github.com/fieldstone/tickets/issues/1",
      raw: expect.objectContaining({ number: 1 }),
      applied: [
        { rule: "label-support", field: "team", from: null, to: "support" },
      ],
      updatedAt: "2026-12-20T10:00:00.000Z",
    });
  });

  it("sends the newest stored change next time, and overwrites a closed issue", async () => {
    const issues = [
      issue(1, "2026-12-20T10:00:00Z"),
      issue(2, "2026-12-21T10:00:00Z"),
      issue(3, "2026-12-22T10:00:00Z"),
    ];
    const github = fakeGitHub(REPO, issues);
    await pull(github);
    github.calls.length = 0;
    // Issue 1 closes, which is a change.
    issues[0] = issue(1, "2026-12-22T12:00:00Z", { state: "CLOSED" });

    // since is inclusive: issue 3, the newest stored, comes again.
    expect(await pull(github)).toEqual({
      since: "2026-12-22T10:00:00.000Z",
      count: 2,
      missed: 0,
      gone: 0,
    });

    expect(lists(github)).toEqual([
      expect.objectContaining({ since: "2026-12-22T10:00:00.000Z" }),
    ]);
    const tickets = await listTickets();
    expect(tickets).toHaveLength(3);
    expect(tickets[0]).toMatchObject({
      key: "fieldstone/tickets#1",
      state: "closed",
      updatedAt: "2026-12-22T12:00:00.000Z",
    });
  });

  it("starts a new repository with a full pull, whatever another one holds", async () => {
    await pull(fakeGitHub(REPO, [issue(9, "2026-12-22T10:00:00Z")]));
    const other = fakeGitHub("fieldstone/other", [
      issue(1, "2026-01-05T10:00:00Z"),
    ]);

    const result = await withMcp(other.connect, (mcp) =>
      pullTickets(mcp, "fieldstone/other", { perPage: 2 }),
    );

    expect(result).toEqual({ since: null, count: 1, missed: 0, gone: 0 });
    expect(lists(other)[0]).not.toHaveProperty("since");
    expect((await listTickets()).map((t) => t.id)).toContain(
      "github#fieldstone/other#1",
    );
  });

  it("logs each change's lag, but neither the backfill nor the newest row seen again", async () => {
    const issues = [
      fakeIssue(1, "2026-12-20T10:00:00Z"),
      fakeIssue(2, "2026-12-21T10:00:00Z"),
    ];
    const github = fakeGitHub(REPO, issues);
    await pull(github);
    expect(await query("select * from sync_log")).toEqual([]);
    const changed = new Date(Date.now() - 75_000).toISOString();
    issues[0] = fakeIssue(1, changed);

    await pull(github);

    const rows = await query<{
      path: string;
      ticket_id: string;
      lag_seconds: number;
    }>("select path, ticket_id, lag_seconds from sync_log");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      path: "pull",
      ticket_id: `github#${REPO}#1`,
    });
    expect(rows[0].lag_seconds).toBeGreaterThanOrEqual(75);
    expect(rows[0].lag_seconds).toBeLessThan(90);
  });

  it("records the pull's time even when nothing came", async () => {
    const github = fakeGitHub(REPO, []);

    expect(await pull(github)).toEqual({
      since: null,
      count: 0,
      missed: 0,
      gone: 0,
    });

    const sync = await lastSync();
    expect(sync).toMatchObject({ since: null, count: 0 });
    expect(Date.now() - Date.parse(sync!.pulledAt)).toBeLessThan(60_000);
  });

  it("fails loudly on an issue in a shape it doesn't know", async () => {
    const github = fakeGitHub(REPO, [
      issue(1, "2026-12-20T10:00:00Z", { state: "MERGED" as "OPEN" }),
    ]);

    await expect(pull(github)).rejects.toThrow();
    expect(await listTickets()).toEqual([]);
  });
});

describe("findTickets", () => {
  it("finds tickets whose title or body holds every word", async () => {
    await pull(
      fakeGitHub(REPO, [
        issue(1, "2026-12-20T10:00:00Z", {
          title: "Invoice INV-4411 paid twice",
          body: "Paid twice by ACH.",
        }),
        issue(2, "2026-12-21T10:00:00Z", {
          title: "Return label not received",
          body: "The label email never arrived.",
        }),
      ]),
    );

    expect((await findTickets("paid ach")).map((t) => t.key)).toEqual([
      `${REPO}#1`,
    ]);
    expect((await findTickets("LABEL")).map((t) => t.key)).toEqual([
      `${REPO}#2`,
    ]);
    expect(await findTickets("forklift")).toEqual([]);
    for (const typed of ["#2", "2", "ticket 2", "Ticket #2"])
      expect((await findTickets(typed)).map((t) => t.key)).toEqual([
        `${REPO}#2`,
      ]);
    expect(await findTickets("#12")).toEqual([]);
    expect(await findTickets("  ")).toEqual([]);
  });
});
