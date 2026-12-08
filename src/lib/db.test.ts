import { describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { SCHEMA } from "@/lib/schema";

describe("query", () => {
  it("runs a statement with $1 to $n parameters and returns rows as objects", async () => {
    const rows = await query<{ sum: number; word: string }>(
      "select $1::int + $2::int as sum, $3::text as word",
      [2, 3, "hello"],
    );
    expect(rows).toEqual([{ sum: 5, word: "hello" }]);
  });

  it("has run the schema, so the requests table exists", async () => {
    const rows = await query("select count(*)::int as n from requests");
    expect(rows).toEqual([{ n: expect.any(Number) }]);
  });
});

describe("the schema", () => {
  it("is safe to run again on a database that already ran it", async () => {
    for (const statement of SCHEMA) await query(statement);
    for (const statement of SCHEMA) await query(statement);
  });
});
