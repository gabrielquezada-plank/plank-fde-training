import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { afterEach, describe, expect, it, vi } from "vitest";

import { query } from "@/lib/db";
import { AS_APP, SCHEMA } from "@/lib/schema";

/** The app's modules as another customer's deployment loads them. */
async function deployment(customer: string) {
  vi.resetModules();
  vi.stubEnv("CUSTOMER", customer);
  // globalThis keeps the connection, so both deployments share one database.
  return {
    ...(await import("@/lib/db")),
    ...(await import("@/lib/memory")),
    ...(await import("@/lib/prompts")),
    ...(await import("@/lib/rate-limit")),
    ...(await import("@/lib/unified")),
  };
}

afterEach(() => vi.unstubAllEnvs());

describe("query", () => {
  it("runs a statement with $1 to $n parameters and returns rows as objects", async () => {
    const rows = await query<{ sum: number; word: string }>(
      "select $1::int + $2::int as sum, $3::text as word",
      [2, 3, "hello"],
    );
    expect(rows).toEqual([{ sum: 5, word: "hello" }]);
  });

  it("runs as workbot_app, which owns nothing and bypasses nothing", async () => {
    const rows = await query(
      `select current_user::text as name, rolsuper, rolbypassrls,
         (select count(*)::int from pg_class where relowner = r.oid) as owned
       from pg_roles r where rolname = current_user`,
    );
    expect(rows).toEqual([
      { name: "workbot_app", rolsuper: false, rolbypassrls: false, owned: 0 },
    ]);
    await expect(query("alter table notes add column x text")).rejects.toThrow(
      "must be owner",
    );
  });
});

describe("two tenants on one database", () => {
  const issue = (title: string) => ({
    id: "github#acme/t#3",
    source: "github" as const,
    key: "acme/t#3",
    title,
    body: "",
    state: "open" as const,
    assignee: null,
    labels: [],
    team: null,
    link: "https://github.com/acme/t/issues/3",
    raw: {},
    updatedAt: "2026-12-28T09:00:00.000Z",
  });

  it("keeps each one's rows apart, the same keys included", async () => {
    const stock = await deployment("fieldstone-supply");
    const dental = await deployment("harbor-dental");
    for (const [app, name] of [
      [stock, "stock"],
      [dental, "dental"],
    ] as const) {
      expect(await app.upsertTicket(issue(name))).toBe(true);
      expect(
        await app.remember("v1", [{ kind: "preference", text: "Likes tea." }]),
      ).toBe(1);
      expect((await app.hit("visitor:v1")).count).toBe(1);
      expect((await app.promptOf("p", "v1", `${name} prompt`)).text).toBe(
        `${name} prompt`,
      );
    }
    // No filter in either statement: the policy is what separates them.
    const titles = "select title, tenant from tickets";
    expect(await stock.query(titles)).toEqual([
      { title: "stock", tenant: "fieldstone-supply" },
    ]);
    expect(await dental.query(titles)).toEqual([
      { title: "dental", tenant: "harbor-dental" },
    ]);
    await dental.query("delete from tickets");
    expect(await stock.query(titles)).toHaveLength(1);
  });

  it("refuses a write as another tenant", async () => {
    await expect(
      query(
        "insert into notes (title, body, tenant) values ('a', 'b', 'harbor-dental')",
      ),
    ).rejects.toThrow("row-level security");
  });
});

describe("the schema", () => {
  const embedded = () => new PGlite("memory://", { extensions: { vector } });
  const setTenant = "select set_config('app.tenant', $1, false)";

  it("moves a database from before tenants, and is safe to run again", async () => {
    const db = embedded();
    await db.query(setTenant, ["acme"]);
    const day30 = SCHEMA.findIndex((s) => s.includes("to caller"));
    for (const statement of SCHEMA.slice(0, day30)) await db.query(statement);
    await db.query(
      "insert into cache (tenant, key, value, fetched_at) values ('visitor-1', 'k', 'v', now())",
    );
    await db.query(
      "insert into filings (key, kind) values ('REQ-1', 'ticket')",
    );
    for (const statement of SCHEMA) await db.query(statement);
    // A second tenant with the same key, then every start after it.
    await db.query(setTenant, ["other"]);
    await db.query(
      "insert into filings (key, kind) values ('REQ-1', 'ticket')",
    );
    for (const statement of SCHEMA) await db.query(statement);

    expect(
      (await db.query("select tenant, caller, key from cache")).rows,
    ).toEqual([{ tenant: "acme", caller: "visitor-1", key: "k" }]);
    expect(
      (await db.query("select tenant from filings order by tenant")).rows,
    ).toEqual([{ tenant: "acme" }, { tenant: "other" }]);
  });

  it("covers a table added later, and forces the policy on every one", async () => {
    const db = embedded();
    for (const statement of SCHEMA) await db.query(statement);
    await db.query("create table later (id int)");
    for (const statement of SCHEMA) await db.query(statement);
    const { rows } = await db.query<{ name: string; covered: boolean }>(
      `select relname as name, relrowsecurity and relforcerowsecurity
         and exists (select 1 from pg_policy where polrelid = c.oid) as covered
       from pg_class c
       where relkind = 'r' and relnamespace = 'public'::regnamespace`,
    );
    expect(rows).toContainEqual({ name: "later", covered: true });
    expect(rows.filter((row) => !row.covered)).toEqual([]);
  });

  it("names the tenant in every unique key but a generated id", async () => {
    const rows = await query<{ def: string }>(
      `select pg_get_indexdef(i.indexrelid) as def from pg_index i
       join pg_class c on c.oid = i.indrelid
       where i.indisunique and c.relnamespace = 'public'::regnamespace
         and not exists (
           select 1 from pg_attribute a
           where a.attrelid = c.oid and i.indnkeyatts = 1
             and a.attnum = i.indkey[0]
             and (a.attidentity <> '' or a.atttypid = 'uuid'::regtype))`,
    );
    expect(rows.length).toBeGreaterThan(8);
    expect(rows.filter(({ def }) => !def.includes("(tenant, "))).toEqual([]);
  });

  it("shows and takes nothing on a connection without a tenant", async () => {
    const db = embedded();
    for (const statement of SCHEMA) await db.query(statement);
    const as = (tenant: string, text: string) =>
      db.transaction(async (tx) => {
        await tx.query(AS_APP, [tenant]);
        return (await tx.query(text)).rows;
      });
    const insert = "insert into notes (title, body) values ('a', 'b')";
    await as("acme", insert);
    expect(await as("acme", "select title from notes")).toHaveLength(1);
    expect(await as("", "select title from notes")).toEqual([]);
    await expect(as("", insert)).rejects.toThrow();
    // As workbot_app with app.tenant never set.
    await db.query("set role workbot_app");
    expect((await db.query("select title from notes")).rows).toEqual([]);
    await expect(db.query(insert)).rejects.toThrow();
  });
});
