import { mkdirSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import postgres from "postgres";

import { DATABASE_URL } from "@/lib/env";
import { SCHEMA } from "@/lib/schema";

export type Row = Record<string, unknown>;

type Database = {
  query: (text: string, params: unknown[]) => Promise<Row[]>;
};

/** Where the embedded database keeps its files when DATABASE_URL is unset. */
const EMBEDDED_DIR = ".data/pg";

function connect(url: string | undefined): Database {
  if (url && url !== "memory://") {
    const sql = postgres(url, { onnotice: () => {} });
    return {
      // unsafe() takes the text and its $1..$n values separately; the values
      // are sent as parameters, never spliced into the text.
      query: async (text, params) => [
        ...(await sql.unsafe<Row[]>(text, params as never[])),
      ],
    };
  }
  // PGlite creates its own folder but not the ones above it.
  if (!url) mkdirSync(EMBEDDED_DIR, { recursive: true });
  // pgvector, so the embedded database runs the same schema as Postgres.
  const db = new PGlite(url ?? EMBEDDED_DIR, { extensions: { vector } });
  return {
    query: async (text, params) => (await db.query<Row>(text, params)).rows,
  };
}

async function open(): Promise<Database> {
  const db = connect(DATABASE_URL);
  for (const statement of SCHEMA) await db.query(statement, []);
  return db;
}

// Next.js bundles each route on its own, so a module-level connection would
// give every route its own. globalThis holds one per server process, and an
// embedded database can only be open in one process at a time.
const DB = Symbol.for("workbot.db");
type Global = typeof globalThis & { [DB]?: Promise<Database> };

function database(): Promise<Database> {
  const g = globalThis as Global;
  g[DB] ??= open().catch((error: unknown) => {
    // Let the next query try again instead of keeping a failed connection.
    delete g[DB];
    throw error;
  });
  return g[DB];
}

/**
 * Runs one statement with $1 to $n parameters and returns the rows as objects.
 * The first call opens the database and runs the schema.
 */
export async function query<T extends Row = Row>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await (await database()).query(text, params)) as T[];
}
