import { describe, expect, it } from "vitest";

import { salesExport, xlsxFrom } from "@/lib/fixtures/xlsx";
import { MAX_ROWS, type QueryResult, withSandbox } from "@/lib/sandbox";
import { readSheet } from "@/lib/sheets";

const sales = readSheet(salesExport(400));
/** Each query's result or its error, all in one sandbox. */
const runAll = (...queries: string[]) =>
  withSandbox(sales, (run) =>
    Promise.all(
      queries.map((sql) =>
        run(sql).catch((error: Error) => error.message.split("\n")[0]),
      ),
    ),
  );
const rowsOf = (result: QueryResult | string | undefined) =>
  (result as QueryResult).rows;

describe("withSandbox", () => {
  it("runs a SELECT over the sheet, and stops at 50 rows", async () => {
    const [sum, all] = await runAll(
      'select count(*), round(sum("total"), 2) from sheet',
      'select "order" from sheet',
    );
    const total = sales.totals?.find(({ column }) => column === "total");
    expect(rowsOf(sum)).toEqual([["400", total?.stated]]);
    expect(rowsOf(all)).toHaveLength(MAX_ROWS);
    expect(all).toMatchObject({ columns: ["order"], more: true });
  });

  it("keeps each type: a day stays its day, and a large integer its digits", async () => {
    const sheet = readSheet(
      xlsxFrom([
        ["Day", "Moment", "Paid", "Mixed"],
        [
          new Date("2025-12-31"),
          new Date("2025-03-01T09:30:00Z"),
          true,
          new Date("2025-01-02"),
        ],
        [null, null, null, "n/a"],
      ]),
    );
    const result = await withSandbox(sheet, (run) =>
      run("select *, 12345678901234567890::hugeint as big from sheet"),
    );
    expect(result.rows).toEqual([
      [
        "2025-12-31",
        "2025-03-01 09:30:00",
        true,
        "2025-01-02",
        "12345678901234567890",
      ],
      [null, null, null, "n/a", "12345678901234567890"],
    ]);
    expect(result.more).toBe(false);
  });

  it("answers the questions people ask of an export", async () => {
    const results = await runAll(
      `select "sales_rep", round(sum("total"), 2) as revenue from sheet
       where month("date") = 12 group by all order by revenue desc limit 1`,
      `select date_trunc('month', "date") as m, sum("units"),
         sum(sum("units")) over (order by m) from sheet group by m order by m`,
      `with t as (select extract(quarter from "date") as q, * from sheet)
       select q, count(*) filter (where "product" ilike '%shelf%'),
         case when avg("discount") > 0.03 then 'high' else 'low' end
       from t where "date" between date '2025-01-01' and date '2025-12-31'
         and "date" + interval 1 day > date '2025-01-01'
       group by q having count(distinct "region") > 1`,
    );
    for (const result of results) expect(result).toHaveProperty("rows");
  });

  it("refuses anything that isn't exactly one SELECT", async () => {
    const refused = await runAll(
      "insert into sheet select * from sheet",
      "delete from sheet",
      "drop table sheet",
      "create table t as select 1",
      "select 1; select 2",
      "copy sheet to '/tmp/sheet.csv'",
      "attach '/tmp/other.db'",
      "install httpfs",
      "set threads = 8",
      "pragma database_list",
      "call duckdb_settings()",
      "not sql",
      "",
    );
    for (const result of refused) expect(result).toBeTypeOf("string");
  });

  it("can't write through a SELECT, nor change what the next query sees", async () => {
    await withSandbox(sales, async (run) => {
      await expect(
        run('with x as (delete from sheet returning "order") select * from x'),
      ).rejects.toThrow();
      expect((await run("select count(*) from sheet")).rows).toEqual([["400"]]);
    });
  });

  it("reads no file, folder, setting or other table function", async () => {
    const refused = await runAll(
      "select * from read_csv('/etc/hosts')",
      "select * from read_text('package.json')",
      "select * from read_blob('/etc/hosts')",
      "select * from 'package.json'",
      "select * from glob('/*')",
      "select * from duckdb_settings()",
      "select getenv('HOME')",
      "select current_setting('memory_limit')",
      "select * from query('select 1')",
      "select system.main.repeat('a', 3)",
    );
    for (const result of refused) expect(result).toBeTypeOf("string");
  });

  it("calls no function that builds text past the memory limit", async () => {
    const refused = await runAll(
      "select repeat('a', 2000000000)",
      "select lpad('a', 2000000000, 'b')",
      "select format('{:>2000000000}', 'a')",
      "select printf('%2000000000d', 1)",
      "with recursive r as (select 'a' as x union all select x || x from r) select max(x) from r",
      "select 'a'::blob::bit::varchar::blob::bit::varchar",
    );
    expect(refused).toEqual([
      "The function repeat isn't available here.",
      "The function lpad isn't available here.",
      "The function format isn't available here.",
      "The function printf isn't available here.",
      "The function || isn't available here.",
      "The type blob isn't available here.",
    ]);
  });

  it("stops a runaway query after 5 seconds, and the next one runs", async () => {
    await withSandbox(sales, async (run) => {
      await expect(
        run("select count(*) from sheet a, sheet b, sheet c, sheet d, sheet e"),
      ).rejects.toThrow("over 5 seconds");
      expect((await run("select count(*) from sheet")).rows).toEqual([["400"]]);
    });
  }, 15_000);

  it("lets a query left running finish before it closes", async () => {
    let left: Promise<unknown> | undefined;
    await withSandbox(sales, async (run) => {
      left = run("select count(*) from sheet a, sheet b, sheet c");
    });
    await expect(left).resolves.toMatchObject({ rows: [["64000000"]] });
  });

  it("caps a cell, a result's text and the SQL's length", async () => {
    const long = "x".repeat(2_000);
    const sheet = readSheet(
      xlsxFrom([
        ["Text", "N"],
        ...Array.from({ length: 40 }, (_, i) => [long, i]),
      ]),
    );
    await withSandbox(sheet, async (run) => {
      const { rows, more } = await run("select * from sheet");
      expect(rows[0][0]).toBe(`${"x".repeat(500)}…`);
      expect(rows.length).toBeLessThan(20);
      expect(more).toBe(true);
      await expect(run(`select '${"a".repeat(4_000)}'`)).rejects.toThrow(
        "over 4000 characters",
      );
    });
  });
});
