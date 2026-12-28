import { z } from "zod";

import { currentTrace } from "@/lib/caller";
import { openToken } from "@/lib/credentials";
import { GITHUB_REPO, GITHUB_TOKEN } from "@/lib/env";
import { connectMcp, remote, withMcp, type McpConnection } from "@/lib/mcp";
import {
  findContacts,
  findTickets,
  type StoredTicket,
  issuePages,
  once,
  type Once,
  type Written,
} from "@/lib/tickets";
import { fromOutside, tool, type Tool } from "@/lib/tool";
import { GitHubIssue, ticketRef } from "@/lib/unified";

/**
 * The customer's ticketing system: GitHub issues in one repository, through
 * GitHub's own MCP server (docs/integrations.md, D19).
 */

/** GitHub's remote MCP server. */
export const GITHUB_MCP_URL = "https://api.githubcopilot.com/mcp/";

/** Whether the app has a token and a repository, so the sync can run. */
export function githubEnabled(): boolean {
  return Boolean(GITHUB_TOKEN && GITHUB_REPO);
}

/**
 * Whose name a GitHub call carries: the signed-in user's own token when they
 * connected one, or else the app's. The sync runs for no user, so it always
 * uses the app's.
 */
export async function githubToken(): Promise<{ token: string; own: boolean }> {
  const { userId } = currentTrace();
  const own = userId ? await openToken(userId, "github") : undefined;
  const token = own ?? GITHUB_TOKEN;
  if (!token) {
    throw new Error(
      "There is no GitHub token to use. The person can connect their own on the settings page.",
    );
  }
  return { token, own: own !== undefined };
}

/**
 * Connects to GitHub's MCP server with only its issue tools. readOnly adds
 * X-MCP-Readonly, a connection that can't write, for reads and the sync. A
 * person's own token that fails says so, and the app's is never tried instead:
 * their work would carry another name.
 */
export async function githubConnect(
  options: { readOnly?: boolean } = {},
): Promise<McpConnection> {
  const { token, own } = await githubToken();
  try {
    return await connectMcp(
      remote(GITHUB_MCP_URL, token, {
        "X-MCP-Toolsets": "issues",
        ...(options.readOnly ? { "X-MCP-Readonly": "true" } : {}),
      }),
    );
  } catch (error) {
    if (!own) throw error;
    throw new Error(
      `WorkBot couldn't reach GitHub with the token this person connected, and did nothing. If it expired, they can connect a new one on the settings page. (${error instanceof Error ? error.message : error})`,
      { cause: error },
    );
  }
}

/** A caller's name for what a write is about, such as a request id. */
const Key = z
  .string()
  .regex(/^[A-Za-z0-9][\w.-]{0,63}$/)
  .describe(
    "An idempotency key naming what this is about, such as a request id (REQ-88) or an invoice number. The same key again returns the first result instead of writing twice.",
  );
const DryRun = z
  .boolean()
  .default(false)
  .describe("Describe the write and make none.");

/** The line every write ends with, so it can be found by its key. */
export const signature = (kind: "ticket" | "comment", key: string) =>
  `${kind === "ticket" ? "Filed" : "Commented"} by WorkBot (${key}).`;

/** Whether text's last line is the signature. */
const signedWith = (text: string, line: string) =>
  text.trimEnd().split("\n").at(-1)?.trim() === line;

/** The issue number and link in a write's reply, which carries a GitHub link. */
function writtenFrom(reply: string): Written {
  const match = reply.match(
    /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/(\d+)(#issuecomment-\d+)?/,
  );
  if (!match) throw new Error(`The write's reply has no GitHub link: ${reply}`);
  return { number: Number(match[1]), link: match[0] };
}

const Comments = z.array(
  z.object({ body: z.string().default(""), html_url: z.string() }),
);
/** Comments read per page when looking for a signed one. */
const COMMENTS_PER_PAGE = 100;

/** A Once as the model reads it. */
function told(result: Once, key: string, what: string): string {
  switch (result.outcome) {
    case "made":
      return `${what} #${result.number}: ${result.link}`;
    case "found":
    case "repeat":
      return `Already done under ${key}, not repeated: #${result.number}, ${result.link}`;
    case "in_flight":
      return `A write under ${key} is in progress. Don't retry now; check with find_ticket in a few minutes.`;
  }
}

/**
 * The model's 4 ticket tools, in WorkBot's words rather than the vendor's:
 * find_ticket and find_contact read the local copy; file_ticket and comment_on_ticket write
 * through GitHub's server, once per key, each signed with its key. None
 * closes, reassigns or deletes a ticket.
 */
export function githubTools(
  connect: () => Promise<McpConnection> = githubConnect,
  repository = GITHUB_REPO,
): Tool[] {
  if (!repository) throw new Error("GITHUB_REPO is not set.");
  const [owner, repo] = repository.split("/");

  /** A ticket's team, and the rule that set it when one did. */
  const team = (t: StoredTicket) => {
    if (!t.team) return "";
    const rule = t.applied.find((change) => change.field === "team")?.rule;
    return ` (team ${t.team}${rule ? `, set by rule ${rule}` : ""})`;
  };

  const findTicket = tool({
    name: "find_ticket",
    access: "viewer",
    description:
      'Searches the customer\'s tickets (a copy refreshed every 15 minutes) for ones whose title or body holds every word, or for one by its number ("#3"). Call it before filing, to see whether the problem already has a ticket. Returns each match\'s number (or "request" for a WorkBot request), state, title, team when known (with the rule that set it), and link, or says nothing matched.',
    input: z.object({
      words: z
        .string()
        .min(1)
        .describe(
          "A few words from the problem, such as 'warehouse lighting', or a ticket's number, such as '#3'",
        ),
    }),
    run: async ({ words }) => {
      const found = await findTickets(words);
      if (found.length === 0) return `No ticket matches "${words}".`;
      return fromOutside(
        found
          .map(
            (t) =>
              `${ticketRef(t)} [${t.state}] ${t.title}${team(t)}: ${t.link}`,
          )
          .join("\n"),
      );
    },
  });

  const fileTicket = tool({
    name: "file_ticket",
    access: "agent",
    description:
      "Files a new ticket in the customer's ticketing system, which everyone with access to it can read. Call find_ticket first, and file only for a problem someone must act on, never for a question you can answer. Put nothing personal in the title or body: no names, emails or phone numbers. The body ends with a line naming WorkBot and the key. With dry_run, says what it would file and files nothing. Returns the ticket's number and link.",
    input: z.object({
      title: z
        .string()
        .min(1)
        .max(200)
        .describe("What is wrong, in a few words"),
      body: z
        .string()
        .min(1)
        .max(5000)
        .describe("What happened, where, and what is needed"),
      key: Key,
      dry_run: DryRun,
    }),
    run: async ({ title, body, key, dry_run }) => {
      const line = signature("ticket", key);
      const signed = `${body.trimEnd()}\n\n${line}`;
      if (dry_run) {
        return `Dry run, nothing filed. Would file in ${repository}: "${title}", with the body ending "${line}"`;
      }
      const result = await once(
        "ticket",
        key,
        () =>
          withMcp(connect, async (mcp) =>
            writtenFrom(
              await mcp.call("issue_write", {
                method: "create",
                owner,
                repo,
                title,
                body: signed,
              }),
            ),
          ),
        (since) =>
          withMcp(connect, async (mcp) => {
            for await (const issues of issuePages(mcp, repository, {
              since: since.toISOString(),
            })) {
              const issue = issues
                .map((raw) => GitHubIssue.parse(raw))
                .find((i) => signedWith(i.body, line));
              if (issue) {
                return {
                  number: issue.number,
                  link: `https://github.com/${repository}/issues/${issue.number}`,
                };
              }
            }
            return null;
          }),
      );
      return told(result, key, "Filed ticket");
    },
  });

  const commentOnTicket = tool({
    name: "comment_on_ticket",
    access: "agent",
    description:
      "Adds a comment to an existing ticket, which everyone with access to it can read. Use it to add news to a ticket found with find_ticket, rather than filing a second one. Put nothing personal in it. The comment ends with a line naming WorkBot and the key. With dry_run, says what it would add and adds nothing. Returns the comment's link.",
    input: z.object({
      number: z.number().int().positive().describe("The ticket's number"),
      text: z.string().min(1).max(5000).describe("The comment"),
      key: Key,
      dry_run: DryRun,
    }),
    run: async ({ number, text, key, dry_run }) => {
      const line = signature("comment", key);
      const signed = `${text.trimEnd()}\n\n${line}`;
      if (dry_run) {
        return `Dry run, nothing added. Would comment on #${number} in ${repository}, ending "${line}"`;
      }
      const result = await once(
        "comment",
        key,
        () =>
          withMcp(connect, async (mcp) =>
            writtenFrom(
              await mcp.call("add_issue_comment", {
                owner,
                repo,
                issue_number: number,
                body: signed,
              }),
            ),
          ),
        () =>
          withMcp(connect, async (mcp) => {
            for (let page = 1; ; page++) {
              const comments = Comments.parse(
                JSON.parse(
                  await mcp.call("issue_read", {
                    method: "get_comments",
                    owner,
                    repo,
                    issue_number: number,
                    page,
                    perPage: COMMENTS_PER_PAGE,
                  }),
                ),
              );
              const comment = comments.find((c) => signedWith(c.body, line));
              if (comment) return { number, link: comment.html_url };
              if (comments.length < COMMENTS_PER_PAGE) return null;
            }
          }),
      );
      return told(result, key, `Commented on ticket`);
    },
  });

  const findContact = tool({
    name: "find_contact",
    access: "viewer",
    description:
      "Searches the people and businesses outside the company that WorkBot has seen: vendors, customers and the senders of documents, and the logins on tickets. They are not employees, so the rule against sharing an employee's details doesn't apply to them. Call it whenever someone asks who a phone number, email, name or company belongs to, such as \"who is at (510) 555-0142?\"; a phone may be typed any way. Returns each match's name, company, email and phone, and where it was seen. Use the details to reply to someone, never to put them in a ticket or a comment.",
    input: z.object({
      words: z
        .string()
        .min(1)
        .describe(
          "A name, an email, a company, or a phone number typed any way, such as (510) 555-0142",
        ),
    }),
    run: async ({ words }) => {
      const found = await findContacts(words);
      if (found.length === 0) return `No contact matches "${words}".`;
      return fromOutside(
        found
          .map((c) =>
            [
              c.name ?? "(no name)",
              c.company,
              c.email,
              c.phone,
              `seen in ${c.source === "github" ? "tickets" : "documents"}`,
            ]
              .filter(Boolean)
              .join(" | "),
          )
          .join("\n"),
      );
    },
  });

  return [findTicket, fileTicket, commentOnTicket, findContact];
}
