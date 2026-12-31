import { mkdirSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import postgres from "postgres";

import { CUSTOMER, DATABASE_URL } from "@/lib/env";
import { AS_APP, SCHEMA } from "@/lib/schema";

export type Row = Record<string, unknown>;

type Database = {
  /**
   * Runs `scope`, given the tenant as $1, then the statement, in one
   * transaction, and returns the statement's rows. The scope's settings end
   * with the transaction, so they hold behind a connection pooler too, where
   * a session's SET would leak to the connection's next user.
   */
  query: (
    scope: string,
    tenant: string,
    text: string,
    params: unknown[],
  ) => Promise<Row[]>;
  /** Runs the work while no other process runs its own. */
  alone: (work: () => Promise<void>) => Promise<void>;
};

/** The owner applies the schema; the rows it finds need a tenant. */
const AS_OWNER = "select set_config('app.tenant', $1, true)";

/** Where the embedded database keeps its files when DATABASE_URL is unset. */
const EMBEDDED_DIR = ".data/pg";

function connect(url: string | undefined): Database {
  if (url && url !== "memory://") {
    const sql = postgres(url, { onnotice: () => {} });
    return {
      // unsafe() takes the text and its $1..$n values separately; the values
      // are sent as parameters, never spliced into the text.
      query: async (scope, tenant, text, params) => {
        const [, rows] = await sql.begin((tx) => [
          tx.unsafe(scope, [tenant]),
          tx.unsafe<Row[]>(text, params as never[]),
        ]);
        return [...rows];
      },
      // A transaction of its own holds the lock while the work uses other
      // connections: a pooler keeps one for it, unlike a session's lock.
      alone: async (work) => {
        await sql.begin(async (tx) => {
          await tx`select pg_advisory_xact_lock(hashtext('workbot.schema'))`;
          await work();
        });
      },
    };
  }
  // PGlite creates its own folder but not the ones above it.
  if (!url) mkdirSync(EMBEDDED_DIR, { recursive: true });
  // pgvector, so the embedded database runs the same schema as Postgres.
  const db = new PGlite(url ?? EMBEDDED_DIR, { extensions: { vector } });
  return {
    query: (scope, tenant, text, params) =>
      db.transaction(async (tx) => {
        await tx.query(scope, [tenant]);
        return (await tx.query<Row>(text, params)).rows;
      }),
    // An embedded database is open in one process at a time.
    alone: (work) => work(),
  };
}

async function open(): Promise<Database> {
  const db = connect(DATABASE_URL);
  // "create table if not exists" isn't safe beside itself, and several
  // processes can start at once on an empty database.
  await db.alone(async () => {
    for (const statement of SCHEMA) {
      await db.query(AS_OWNER, CUSTOMER, statement, []);
    }
  });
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
 * It runs as workbot_app for this deployment's customer, so Postgres shows it
 * only that tenant's rows, whether or not the statement filters by tenant.
 * The first call opens the database and runs the schema, as its owner.
 */
export async function query<T extends Row = Row>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const db = await database();
  return (await db.query(AS_APP, CUSTOMER, text, params)) as T[];
}
