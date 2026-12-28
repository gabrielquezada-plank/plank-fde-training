// WorkBot's database MCP server. Claude Code starts it from .mcp.json and talks
// to it over stdio. Node loads .env.local (--env-file-if-exists), and
// src/lib/env.ts reads DATABASE_URL from it.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import postgres from "postgres";

import { CUSTOMER, DATABASE_URL } from "@/lib/env";
import { AS_APP } from "@/lib/schema";
import { databaseServer } from "@/mcp/database";

// An embedded PGlite database can be open in only one process, and the app may
// already have it open, so this server needs a Postgres server to connect to.
if (!DATABASE_URL || !/^postgres(ql)?:\/\//.test(DATABASE_URL)) {
  console.error(
    "The database MCP server needs a postgres:// DATABASE_URL in .env.local.",
  );
  process.exit(1);
}

// Read-only is enforced by Postgres, not by this code, in two layers:
// - The session default makes every transaction read-only. A statement can
//   turn a session default off, so on its own that isn't enough.
// - Each call also runs in its own explicit read-only transaction, sent with
//   Postgres's extended protocol (`simple: false`), which accepts exactly one
//   statement. Without it, postgres.js uses the simple protocol for a query
//   with no parameters, and "commit; delete ..." would end the read-only
//   transaction and then write.
// Each call also runs as the app does, as workbot_app for CUSTOMER, so it sees
// one tenant's rows: a superuser would see every tenant's.
const sql = postgres(DATABASE_URL, {
  onnotice: () => {},
  connection: { default_transaction_read_only: true },
});

const server = databaseServer((text, params = []) =>
  sql.begin("read only", async (tx) => {
    await tx.unsafe(AS_APP, [CUSTOMER]);
    return [
      ...(await tx.unsafe<Record<string, unknown>[]>(text, params as never[], {
        simple: false,
      })),
    ];
  }),
);

// tsx runs this file as CommonJS, which has no top-level await.
server.connect(new StdioServerTransport()).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
