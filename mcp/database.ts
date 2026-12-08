// WorkBot's database MCP server. Claude Code starts it from .mcp.json and talks
// to it over stdio. Node loads .env.local (--env-file-if-exists), and
// src/lib/env.ts reads DATABASE_URL from it.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import postgres from "postgres";

import { DATABASE_URL } from "@/lib/env";
import { databaseServer } from "@/mcp/database";

// An embedded PGlite database can be open in only one process, and the app may
// already have it open, so this server needs a Postgres server to connect to.
if (!DATABASE_URL || !/^postgres(ql)?:\/\//.test(DATABASE_URL)) {
  console.error(
    "The database MCP server needs a postgres:// DATABASE_URL in .env.local.",
  );
  process.exit(1);
}

// Read-only is enforced by Postgres: every transaction on this connection is
// read-only, so a write fails whatever SQL the model sends.
const sql = postgres(DATABASE_URL, {
  max: 1,
  onnotice: () => {},
  connection: { default_transaction_read_only: true },
});

const server = databaseServer(async (text, params = []) => [
  ...(await sql.unsafe<Record<string, unknown>[]>(text, params as never[])),
]);

// tsx runs this file as CommonJS, which has no top-level await.
server.connect(new StdioServerTransport()).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
