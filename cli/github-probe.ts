// pnpm github:probe: connects to GitHub's MCP server with the SDK's own
// Client, read-only and narrowed to the issue tools, lists the tools, reads
// one page of the tickets' repository, and times each step. Then it connects
// with a fake token and prints the error, so an expired token is recognized
// when it comes. It never prints the token. Costs no model money.

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { GITHUB_REPO, GITHUB_TOKEN } from "@/lib/env";
import { GITHUB_MCP_URL } from "@/lib/github";

const connect = async (token: string) => {
  const client = new Client({ name: "workbot-probe", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(GITHUB_MCP_URL), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`,
          "X-MCP-Toolsets": "issues",
          "X-MCP-Readonly": "true",
        },
      },
    }),
  );
  return client;
};
const timed = async <T>(label: string, fn: () => Promise<T>) => {
  const started = performance.now();
  const value = await fn();
  console.log(
    `${label}: ${((performance.now() - started) / 1000).toFixed(2)} s`,
  );
  return value;
};

async function main() {
  if (!GITHUB_TOKEN || !GITHUB_REPO) {
    throw new Error("Set GITHUB_TOKEN and GITHUB_REPO in .env.local.");
  }
  const [owner, repo] = GITHUB_REPO.split("/");
  const client = await timed("connect", () => connect(GITHUB_TOKEN!));
  try {
    const { tools } = await timed("tool list", () => client.listTools());
    console.log(
      `${tools.length} tools: ${tools.map((t) => t.name).join(", ")}`,
    );
    const page = await timed("one page of issues", () =>
      client.callTool({
        name: "list_issues",
        arguments: { owner, repo, perPage: 100 },
      }),
    );
    const text = (page.content as { type: string; text?: string }[])
      .map((part) => part.text ?? "")
      .join("\n");
    if (page.isError) throw new Error(`list_issues failed: ${text}`);
    const { issues = [], pageInfo } = JSON.parse(text) as {
      issues?: { number: number; title: string; state: string }[];
      pageInfo?: { hasNextPage: boolean; endCursor?: string };
    };
    for (const issue of issues) {
      console.log(`#${issue.number} ${issue.state} ${issue.title}`);
    }
    console.log(
      `${issues.length} issues; next page: ${pageInfo?.hasNextPage ?? false}`,
    );
  } finally {
    await client.close();
  }

  try {
    await connect("ghp_invalid");
    console.log("A fake token connected, which it shouldn't.");
  } catch (error) {
    const e = error as { code?: number; message?: string };
    console.log(`fake token: ${e.code ?? "no code"} ${e.message ?? error}`);
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
