import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { createRequest } from "@/lib/requests";
import { AS_APP, SCHEMA } from "@/lib/schema";
import { databaseServer, MAX_ROWS, type Query } from "@/mcp/database";

type Text = { type: "text"; text: string };

let client: Client;

/** Connects a client to a server over the given query, in this process. */
async function connect(run: Query) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await databaseServer(run).connect(serverSide);
  const c = new Client({ name: "test", version: "1.0.0" });
  await c.connect(clientSide);
  return c;
}

/** Calls a tool and returns its JSON result, or its error text. */
async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Text[])[0].text;
  return result.isError
    ? { error: text }
    : (JSON.parse(text) as Record<string, unknown>);
}

beforeEach(async () => {
  await query("delete from requests");
  await createRequest({
    title: "Badge printer out of labels",
    details: "Since Monday.",
    team: "operations",
    priority: "high",
  });
  client = await connect(query);
});

afterEach(async () => {
  await client.close();
});

describe("databaseServer", () => {
  it("offers the query, schema and describe-table tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "describe-table",
      "query",
      "schema",
    ]);
  });

  it("query runs a statement and returns its rows", async () => {
    const result = await call("query", {
      sql: "select team, count(*)::int as count from requests group by team",
    });
    expect(result).toEqual({
      rowCount: 1,
      truncated: false,
      rows: [{ team: "operations", count: 1 }],
    });
  });

  it(`query returns at most ${MAX_ROWS} rows`, async () => {
    const result = await call("query", {
      sql: "select n from generate_series(1, 150) as n",
    });
    expect(result.rowCount).toBe(150);
    expect(result.truncated).toBe(true);
    expect(result.rows).toHaveLength(MAX_ROWS);
  });

  it("query returns a failing statement's error as a result", async () => {
    const result = await call("query", { sql: "select * from nowhere" });
    expect(result.error).toMatch(/nowhere/);
  });

  it("schema returns columns and constraints", async () => {
    const result = await call("schema");
    expect(result.columns).toContainEqual(
      expect.objectContaining({ table_name: "requests", column_name: "title" }),
    );
    expect(result.constraints).toContainEqual(
      expect.objectContaining({
        table_name: "requests",
        type: "p",
        definition: "PRIMARY KEY (id)",
      }),
    );
  });

  it("describe-table returns columns, the row count and sample rows", async () => {
    const result = await call("describe-table", { table: "requests" });
    expect(result.rowCount).toBe(1);
    expect(result.columns).toContainEqual(
      expect.objectContaining({ column_name: "team" }),
    );
    expect(result.sample).toEqual([
      expect.objectContaining({ title: "Badge printer out of labels" }),
    ]);
  });

  it.each(["nowhere", 'requests"; drop table requests; --'])(
    "describe-table refuses %j, which isn't a table, before running SQL",
    async (table) => {
      const result = await call("describe-table", { table });
      expect(result.error).toMatch(/Unknown table/);
      expect(await query("select count(*)::int as n from requests")).toEqual([
        { n: 1 },
      ]);
    },
  );

  it("lists the tables at db://tables", async () => {
    const { contents } = await client.readResource({ uri: "db://tables" });
    const [resource] = contents;
    expect("text" in resource && JSON.parse(resource.text)).toEqual([
      "cache",
      "cache_reads",
      "channels",
      "chat_state",
      "chunks",
      "contacts",
      "conversations",
      "credentials",
      "dead_letters",
      "documents",
      "event_offsets",
      "events",
      "filings",
      "inbound",
      "inbox",
      "keys",
      "link_codes",
      "locations",
      "memories",
      "notes",
      "notifications",
      "outbound",
      "prompts",
      "rate_limits",
      "realtime_tickets",
      "recordings",
      "reply_parts",
      "reports",
      "requests",
      "sessions",
      "sheets",
      "sync_log",
      "syncs",
      "tickets",
      "traces",
      "users",
      "vendors",
    ]);
  });
});

describe("a read-only connection, set up like mcp/database.ts", () => {
  // The entry point runs each call in its own read-only transaction, as one
  // statement. PGlite's query sends one statement, like simple: false does.
  it.each([
    "delete from requests",
    "set default_transaction_read_only = off",
    "commit; delete from requests",
    "set transaction read write; delete from requests",
    "with gone as (delete from requests returning *) select * from gone",
  ])("leaves the data alone after %j", async (sql) => {
    // pgvector, which the schema needs, as src/lib/db.ts loads it.
    const db = new PGlite("memory://", { extensions: { vector } });
    await db.query("select set_config('app.tenant', 'acme', false)");
    for (const statement of SCHEMA) await db.query(statement);
    await db.query(
      "insert into requests (title, details, team) values ('Kept', 'Kept.', 'support')",
    );
    await db.query("set default_transaction_read_only = on");
    const readOnly = await connect((text, params) =>
      db.transaction(async (tx) => {
        await tx.query("set transaction read only");
        await tx.query(AS_APP, ["acme"]);
        return (await tx.query<Record<string, unknown>>(text, params)).rows;
      }),
    );
    await readOnly.callTool({ name: "query", arguments: { sql } });
    const result = await readOnly.callTool({
      name: "query",
      arguments: { sql: "delete from requests" },
    });
    expect(result.isError).toBe(true);
    expect((result.content as Text[])[0].text).toMatch(/read-only/);
    expect((await db.query("select title from requests")).rows).toEqual([
      { title: "Kept" },
    ]);
    await readOnly.close();
    await db.close();
  });
});
