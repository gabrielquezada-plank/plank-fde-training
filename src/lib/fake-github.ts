import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { connectMcp, type McpConnection } from "@/lib/mcp";

/**
 * GitHub's MCP server in memory, for tests and the injection eval's sink: list_issues pages by perPage
 * behind a cursor, issue_write creates and updates, add_issue_comment and
 * issue_read's get_comments keep comments. A write can be made to fail
 * before it's made, or after (its response lost), and to wait first.
 */

export type FakeIssue = {
  number: number;
  title: string;
  body: string;
  state: "OPEN" | "CLOSED";
  assignees: string[];
  labels: string[];
  updated_at: string;
};
type FakeComment = { issue: number; body: string; html_url: string };
type Failure = "before" | "after";

export function fakeGitHub(repository: string, issues: FakeIssue[] = []) {
  const comments: FakeComment[] = [];
  const calls: { tool: string; args: Record<string, unknown> }[] = [];
  const failures: Failure[] = [];
  let delayMs = 0;
  const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const link = (n: number) => `https://github.com/${repository}/issues/${n}`;
  const text = (value: unknown) => ({
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
  });
  const error = (message: string) => ({
    isError: true,
    content: [{ type: "text" as const, text: message }],
  });

  /** Runs a write, failing as told: before it's made, or after (lost). */
  async function write<T>(make: () => T) {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    const failure = failures.shift();
    if (failure === "before") return error("Server error: try again");
    const made = make();
    if (failure === "after") return error("Connection reset");
    return text(made);
  }

  function server() {
    const s = new McpServer({ name: "github", version: "1.0.0" });
    s.registerTool(
      "list_issues",
      {
        inputSchema: {
          owner: z.string(),
          repo: z.string(),
          orderBy: z.string(),
          direction: z.string(),
          perPage: z.number(),
          since: z.string().optional(),
          state: z.enum(["OPEN", "CLOSED"]).optional(),
          after: z.string().optional(),
        },
      },
      async (args) => {
        calls.push({ tool: "list_issues", args });
        const matching = issues
          .filter((i) => !args.since || i.updated_at >= args.since)
          .filter((i) => !args.state || i.state === args.state)
          .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
        const start = Number(args.after ?? 0);
        const page = matching.slice(start, start + args.perPage);
        const end = start + page.length;
        return text({
          issues: page,
          totalCount: matching.length,
          pageInfo: {
            hasNextPage: end < matching.length,
            endCursor: String(end),
          },
        });
      },
    );
    s.registerTool(
      "issue_write",
      {
        inputSchema: {
          method: z.enum(["create", "update"]),
          owner: z.string(),
          repo: z.string(),
          issue_number: z.number().optional(),
          title: z.string().optional(),
          body: z.string().optional(),
          state: z.enum(["open", "closed"]).optional(),
        },
      },
      async (args) => {
        calls.push({ tool: "issue_write", args });
        return write(() => {
          if (args.method === "update") {
            const issue = issues.find((i) => i.number === args.issue_number)!;
            if (args.state)
              issue.state = args.state === "open" ? "OPEN" : "CLOSED";
            issue.updated_at = now();
            return { id: String(issue.number * 1000), url: link(issue.number) };
          }
          const number = Math.max(0, ...issues.map((i) => i.number)) + 1;
          issues.push({
            number,
            title: args.title ?? "",
            body: args.body ?? "",
            state: "OPEN",
            assignees: [],
            labels: [],
            updated_at: now(),
          });
          return { id: String(number * 1000), url: link(number) };
        });
      },
    );
    s.registerTool(
      "add_issue_comment",
      {
        inputSchema: {
          owner: z.string(),
          repo: z.string(),
          issue_number: z.number(),
          body: z.string(),
        },
      },
      async (args) => {
        calls.push({ tool: "add_issue_comment", args });
        return write(() => {
          const html_url = `${link(args.issue_number)}#issuecomment-${comments.length + 1}`;
          comments.push({
            issue: args.issue_number,
            body: args.body,
            html_url,
          });
          return { id: String(comments.length), url: html_url };
        });
      },
    );
    s.registerTool(
      "issue_read",
      {
        inputSchema: {
          method: z.literal("get_comments"),
          owner: z.string(),
          repo: z.string(),
          issue_number: z.number(),
          page: z.number(),
          perPage: z.number(),
        },
      },
      async (args) => {
        calls.push({ tool: "issue_read", args });
        const all = comments.filter((c) => c.issue === args.issue_number);
        const start = (args.page - 1) * args.perPage;
        return text(
          all
            .slice(start, start + args.perPage)
            .map(({ body, html_url }) => ({ body, html_url })),
        );
      },
    );
    return s;
  }

  return {
    issues,
    comments,
    calls,
    /** The next writes fail, in order: before they're made, or after. */
    fail: (...next: Failure[]) => void failures.push(...next),
    /** Every write waits this long first. */
    slow: (ms: number) => void (delayMs = ms),
    /** A fresh connection, as githubConnect gives one. */
    connect: async (): Promise<McpConnection> => {
      const [client, serverSide] = InMemoryTransport.createLinkedPair();
      await server().connect(serverSide);
      return connectMcp(client);
    },
  };
}

/** An issue as list_issues returns it, changed at the given time. */
export const fakeIssue = (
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
