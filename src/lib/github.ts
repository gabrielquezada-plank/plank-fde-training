import { GITHUB_REPO, GITHUB_TOKEN } from "@/lib/env";
import { connectMcp, remote, type McpConnection } from "@/lib/mcp";

/**
 * The customer's ticketing system: GitHub issues in one repository, through
 * GitHub's own MCP server (docs/integrations.md, D19).
 */

/** GitHub's remote MCP server. */
export const GITHUB_MCP_URL = "https://api.githubcopilot.com/mcp/";

/** Whether a token and a repository are set, so the tickets can be reached. */
export function githubEnabled(): boolean {
  return Boolean(GITHUB_TOKEN && GITHUB_REPO);
}

/**
 * Connects to GitHub's MCP server with only its issue tools. readOnly adds
 * X-MCP-Readonly, a connection that can't write, for reads and the sync.
 */
export function githubConnect(
  options: { readOnly?: boolean } = {},
): Promise<McpConnection> {
  if (!GITHUB_TOKEN || !GITHUB_REPO) {
    throw new Error("Set GITHUB_TOKEN and GITHUB_REPO to reach the tickets.");
  }
  return connectMcp(
    remote(GITHUB_MCP_URL, GITHUB_TOKEN, {
      "X-MCP-Toolsets": "issues",
      ...(options.readOnly ? { "X-MCP-Readonly": "true" } : {}),
    }),
  );
}
