import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

/** Runs one statement with $1..$n parameters and returns the rows. */
export type Query = (
  text: string,
  params?: unknown[],
) => Promise<Record<string, unknown>[]>;

/** The most rows the query tool returns. */
export const MAX_ROWS = 100;

/** JSON that keeps bigint and Date values readable. */
const json = (value: unknown) =>
  JSON.stringify(
    value,
    (_key, v: unknown) => (typeof v === "bigint" ? v.toString() : v),
    2,
  );

const ok = (value: unknown): CallToolResult => ({
  content: [{ type: "text", text: json(value) }],
});

/**
 * A failed call comes back as a result the model can read and retry from,
 * rather than as a protocol error.
 */
const failure = (error: unknown): CallToolResult => ({
  isError: true,
  content: [
    {
      type: "text",
      text: error instanceof Error ? error.message : String(error),
    },
  ],
});

async function tables(query: Query): Promise<string[]> {
  const rows = await query(
    `select table_name from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE'
     order by table_name`,
  );
  return rows.map((row) => String(row.table_name));
}

async function columns(query: Query, table?: string) {
  return query(
    `select table_name, column_name, data_type, is_nullable, column_default
     from information_schema.columns
     where table_schema = 'public' and ($1::text is null or table_name = $1)
     order by table_name, ordinal_position`,
    [table ?? null],
  );
}

/** A quoted identifier. Only used for names already found in the table list. */
const identifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

/**
 * An MCP server over WorkBot's database. It runs whatever SQL the model sends
 * through `query`, so the connection behind `query` must be read-only: that is
 * enforced in Postgres, not here.
 */
export function databaseServer(query: Query): McpServer {
  const server = new McpServer({ name: "workbot-database", version: "1.0.0" });

  server.registerTool(
    "query",
    {
      title: "Run a SQL query",
      description: `Runs one read-only SQL statement against WorkBot's Postgres database and returns at most ${MAX_ROWS} rows. Use the schema tool first to see the tables and columns.`,
      inputSchema: { sql: z.string().min(1).describe("One SQL statement") },
      annotations: { readOnlyHint: true },
    },
    async ({ sql }) => {
      try {
        const rows = await query(sql);
        return ok({
          rowCount: rows.length,
          truncated: rows.length > MAX_ROWS,
          rows: rows.slice(0, MAX_ROWS),
        });
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerTool(
    "schema",
    {
      title: "Describe the schema",
      description:
        "Lists every table's columns and constraints, from information_schema and pg_constraint.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const constraints = await query(
          `select rel.relname as table_name, con.conname as name,
             con.contype as type, pg_get_constraintdef(con.oid) as definition
           from pg_constraint con
           join pg_class rel on rel.oid = con.conrelid
           join pg_namespace ns on ns.oid = rel.relnamespace
           where ns.nspname = 'public'
           order by rel.relname, con.conname`,
        );
        return ok({ columns: await columns(query), constraints });
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerTool(
    "describe-table",
    {
      title: "Describe a table",
      description:
        "Returns one table's columns, its row count and 5 sample rows.",
      inputSchema: { table: z.string().min(1).describe("A table name") },
      annotations: { readOnlyHint: true },
    },
    async ({ table }) => {
      try {
        // A table name can't be a query parameter, so it goes into the SQL
        // only after it matches a table that exists.
        const known = await tables(query);
        if (!known.includes(table)) {
          return failure(
            new Error(
              `Unknown table "${table}". Tables: ${known.join(", ") || "none"}.`,
            ),
          );
        }
        const name = identifier(table);
        const [count] = await query(
          `select count(*)::int as count from ${name}`,
        );
        return ok({
          table,
          columns: await columns(query, table),
          rowCount: count.count,
          sample: await query(`select * from ${name} limit 5`),
        });
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerResource(
    "tables",
    "db://tables",
    {
      title: "Tables",
      description: "The tables in WorkBot's database.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: json(await tables(query)),
        },
      ],
    }),
  );

  return server;
}
