// WorkBot's PostHog MCP server. Claude Code starts it from .mcp.json and talks
// to it over stdio. Node loads .env.local (--env-file-if-exists), and
// src/lib/env.ts reads the PostHog variables from it.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import {
  POSTHOG_API_HOST,
  POSTHOG_PERSONAL_KEY,
  POSTHOG_PROJECT_ID,
} from "@/lib/env";
import { posthogServer } from "@/mcp/posthog";

if (!POSTHOG_PROJECT_ID || !POSTHOG_PERSONAL_KEY) {
  console.error(
    "The PostHog MCP server needs POSTHOG_PROJECT_ID and POSTHOG_PERSONAL_KEY in .env.local.",
  );
  process.exit(1);
}

const key = POSTHOG_PERSONAL_KEY;
const server = posthogServer({
  host: POSTHOG_API_HOST,
  projectId: POSTHOG_PROJECT_ID,
  fetch: (url, init) => {
    const headers = new Headers(init?.headers);
    headers.set("authorization", `Bearer ${key}`);
    return fetch(url, { ...init, headers });
  },
});

// tsx runs this file as CommonJS, which has no top-level await.
server.connect(new StdioServerTransport()).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
