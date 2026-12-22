import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { query } from "@/lib/db";
import { connectMcp, withMcp } from "@/lib/mcp";
import { findTickets, lastSync, listTickets, pullTickets } from "@/lib/tickets";

const REPO = "fieldstone/tickets";

type FakeIssue = {
  number: number;
  title: string;
  body: string;
  state: "OPEN" | "CLOSED";
  assignees: string[];
  labels: string[];
  updated_at: string;
};

/**
 * GitHub's list_issues in memory: issues changed at or after since, oldest
 * change first, perPage at a time behind a cursor. Every call's arguments
 * are kept.
 */
function fakeGitHub(issues: FakeIssue[]) {
  const calls: Record<string, unknown>[] = [];
  const connect = async () => {
    const server = new McpServer({ name: "github", version: "1.0.0" });
    server.registerTool(
      "list_issues",
      {
        description: "Lists issues",
        inputSchema: {
          owner: z.string(),
          repo: z.string(),
          orderBy: z.string(),
          direction: z.string(),
          perPage: z.number(),
          since: z.string().optional(),
          after: z.string().optional(),
        },
      },
      async (args) => {
        calls.push(args);
        const matching = issues
          .filter((i) => !args.since || i.updated_at >= args.since)
          .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
        const start = Number(args.after ?? 0);
        const page = matching.slice(start, start + args.perPage);
        const end = start + page.length;
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                issues: page,
                totalCount: matching.length,
                pageInfo: {
                  hasNextPage: end < matching.length,
                  endCursor: String(end),
                },
              }),
            },
          ],
        };
      },
    );
    const [client, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    return connectMcp(client);
  };
  return { calls, connect };
}

const issue = (
  number: number,
  updated: string,
  extra: Partial<FakeIssue> = {},
): FakeIssue => ({
  number,
  title: `Ticket ${number}`,
  body: `Body of ticket ${number}`,
  state: "OPEN",
  assignees: [],
  labels: [],
  updated_at: updated,
  ...extra,
});

const pull = (github: ReturnType<typeof fakeGitHub>) =>
  withMcp(github.connect, (mcp) => pullTickets(mcp, REPO, { perPage: 2 }));

beforeEach(async () => {
  await query("delete from tickets");
  await query("delete from syncs");
});

describe("pullTickets", () => {
  it("backfills all 3 issues over 2 pages, sending no since", async () => {
    const github = fakeGitHub([
      issue(1, "2026-12-20T10:00:00Z", {
        labels: ["support"],
        assignees: ["dana"],
      }),
      issue(2, "2026-12-21T10:00:00Z"),
      issue(3, "2026-12-22T10:00:00Z"),
    ]);

    expect(await pull(github)).toEqual({ since: null, count: 3 });

    expect(github.calls).toHaveLength(2);
    expect(github.calls[0]).toMatchObject({
      owner: "fieldstone",
      repo: "tickets",
      orderBy: "UPDATED_AT",
      direction: "ASC",
      perPage: 2,
    });
    expect(github.calls[0]).not.toHaveProperty("since");
    expect(github.calls[1]).toMatchObject({ after: "2" });
    const tickets = await listTickets();
    expect(tickets.map((t) => t.id)).toEqual([
      "fieldstone/tickets#3",
      "fieldstone/tickets#2",
      "fieldstone/tickets#1",
    ]);
    expect(tickets[2]).toEqual({
      id: "fieldstone/tickets#1",
      source: "github",
      number: 1,
      title: "Ticket 1",
      body: "Body of ticket 1",
      state: "open",
      assignee: "dana",
      labels: ["support"],
      link: "https://github.com/fieldstone/tickets/issues/1",
      updatedAt: "2026-12-20T10:00:00.000Z",
    });
  });

  it("sends the newest stored change next time, and overwrites a closed issue", async () => {
    const issues = [
      issue(1, "2026-12-20T10:00:00Z"),
      issue(2, "2026-12-21T10:00:00Z"),
      issue(3, "2026-12-22T10:00:00Z"),
    ];
    const github = fakeGitHub(issues);
    await pull(github);
    github.calls.length = 0;
    // Issue 1 closes, which is a change.
    issues[0] = issue(1, "2026-12-22T12:00:00Z", { state: "CLOSED" });

    // since is inclusive: issue 3, the newest stored, comes again.
    expect(await pull(github)).toEqual({
      since: "2026-12-22T10:00:00.000Z",
      count: 2,
    });

    expect(github.calls).toEqual([
      expect.objectContaining({ since: "2026-12-22T10:00:00.000Z" }),
    ]);
    const tickets = await listTickets();
    expect(tickets).toHaveLength(3);
    expect(tickets[0]).toMatchObject({
      number: 1,
      state: "closed",
      updatedAt: "2026-12-22T12:00:00.000Z",
    });
  });

  it("starts a new repository with a full pull, whatever another one holds", async () => {
    await pull(fakeGitHub([issue(9, "2026-12-22T10:00:00Z")]));
    const other = fakeGitHub([issue(1, "2026-01-05T10:00:00Z")]);

    const result = await withMcp(other.connect, (mcp) =>
      pullTickets(mcp, "fieldstone/other", { perPage: 2 }),
    );

    expect(result).toEqual({ since: null, count: 1 });
    expect(other.calls[0]).not.toHaveProperty("since");
    expect((await listTickets()).map((t) => t.id)).toContain(
      "fieldstone/other#1",
    );
  });

  it("records the pull's time even when nothing came", async () => {
    const github = fakeGitHub([]);

    expect(await pull(github)).toEqual({ since: null, count: 0 });

    const sync = await lastSync();
    expect(sync).toMatchObject({ since: null, count: 0 });
    expect(Date.now() - Date.parse(sync!.pulledAt)).toBeLessThan(60_000);
  });

  it("fails loudly on an issue in a shape it doesn't know", async () => {
    const github = fakeGitHub([
      issue(1, "2026-12-20T10:00:00Z", { state: "MERGED" as "OPEN" }),
    ]);

    await expect(pull(github)).rejects.toThrow();
    expect(await listTickets()).toEqual([]);
  });
});

describe("findTickets", () => {
  it("finds tickets whose title or body holds every word", async () => {
    await pull(
      fakeGitHub([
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

    expect((await findTickets("paid ach")).map((t) => t.number)).toEqual([1]);
    expect((await findTickets("LABEL")).map((t) => t.number)).toEqual([2]);
    expect(await findTickets("forklift")).toEqual([]);
    expect(await findTickets("  ")).toEqual([]);
  });
});
