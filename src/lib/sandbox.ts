import type { DuckDBConnection } from "@duckdb/node-api";
import { z } from "zod";

import type { Column, Sheet, Value } from "@/lib/sheets";

/**
 * Runs SQL that a model wrote, over one sheet. The prompt is no boundary: a
 * cell of the sheet can tell the model what to write. So what a bad query
 * can do is decided here:
 *
 * - DuckDB runs in memory and holds only this sheet. It opens no file and no
 *   network connection, loads no extension, and its settings are locked.
 * - A query is one SELECT, by DuckDB's own parser, in a read-only
 *   transaction, and uses only the functions and types listed below.
 * - Its time, its memory, and the rows and text read back are capped.
 *
 * DuckDB's guide says its settings don't replace a separate process. This
 * runs inside the app's: a fault in DuckDB itself would be a fault here.
 */

const SETTINGS = {
  // Nothing spills to disk: over the memory limit, the query fails. First,
  // because DuckDB takes no change to it once external access is off.
  temp_directory: "",
  enable_external_access: "false",
  autoinstall_known_extensions: "false",
  autoload_known_extensions: "false",
  allow_community_extensions: "false",
  allow_persistent_secrets: "false",
  memory_limit: "256MB",
  threads: "2",
};

export const MAX_ROWS = 50;
const MAX_SQL = 4_000;
/** The longest a cell reads back, and all of a result's cells together. */
const MAX_CELL = 500;
const MAX_TEXT = 10_000;
const TIMEOUT_MS = 5_000;

/**
 * The functions a query may call. DuckDB's memory limit doesn't count the
 * text a function builds: one repeat('a', 2000000000) takes gigabytes. So
 * nothing here makes text longer than what it was given, or reads anything
 * but its arguments. An operator is a function too, and || is left out.
 */
const FUNCTIONS = new Set(
  `+ - * / // % ** ^ ~~ !~~ ~~* !~~* like_escape ilike_escape not_like_escape
  count count_star sum avg mean min max median mode quantile quantile_cont
  quantile_disc stddev stddev_samp stddev_pop variance var_samp var_pop corr
  arg_max arg_min max_by min_by first last any_value count_if bool_and bool_or
  approx_count_distinct
  row_number rank dense_rank percent_rank cume_dist ntile lag lead first_value
  last_value nth_value
  round floor ceil ceiling trunc abs sign sqrt ln log log10 log2 exp power pow
  mod greatest least isnan isfinite isinf
  coalesce ifnull nullif if
  lower upper trim ltrim rtrim length len substr substring left right
  split_part contains starts_with ends_with prefix suffix strpos instr position
  regexp_matches regexp_full_match regexp_extract
  year quarter month week day dayofweek isodow dayofyear weekofyear isoyear
  yearweek hour minute second epoch dayname monthname date_part datepart
  date_trunc datetrunc date_diff datediff date_sub date_add last_day make_date
  strftime strptime try_strptime
  to_years to_quarters to_months to_weeks to_days to_hours to_minutes
  to_seconds`
    .split(/\s+/)
    .filter(Boolean),
);

/**
 * The types a query may cast to. A cast can make text longer too: through
 * BLOB and BIT, each letter becomes 8 digits, and the casts nest.
 */
const TYPES = new Set(
  `varchar text char string boolean bool tinyint smallint integer int bigint
  hugeint float real double decimal numeric date time timestamp datetime
  interval`.split(/\s+/),
);

/** A cell as the page and the model get it; a large integer as its digits. */
export type ResultCell = string | number | boolean | null;
export type QueryResult = {
  columns: string[];
  rows: ResultCell[][];
  /** Whether the query had more rows than these. */
  more: boolean;
};

/** Runs one query; throws with what was wrong with it. */
export type RunQuery = (sql: string) => Promise<QueryResult>;

/**
 * Loads the sheet as the table "sheet" into a DuckDB of its own, hands fn the
 * way to query it, and closes it afterward, whatever happens.
 */
export async function withSandbox<T>(
  table: Pick<Sheet, "columns" | "rows">,
  fn: (query: RunQuery) => Promise<T>,
): Promise<T> {
  // Loaded here, so a server where the native library is missing still
  // serves the page.
  const { DuckDBInstance } = await import("@duckdb/node-api");
  const instance = await DuckDBInstance.create(":memory:", SETTINGS);
  const running = new Set<Promise<QueryResult>>();
  try {
    const connection = await instance.connect();
    await load(connection, table);
    await connection.run("set lock_configuration = true");
    // A connection for each query, so an interrupt stops that one alone.
    return await fn((sql) => {
      const result = instance
        .connect()
        .then((own) => run(own, sql).finally(() => own.closeSync()));
      running.add(result);
      return result;
    });
  } finally {
    // An agent out of time leaves its last query running.
    await Promise.allSettled(running);
    instance.closeSync();
  }
}

async function load(
  connection: DuckDBConnection,
  { columns, rows }: Pick<Sheet, "columns" | "rows">,
) {
  const { DuckDBDateValue, DuckDBTimestampValue } =
    await import("@duckdb/node-api");
  await connection.run(
    `create table sheet (${columns.map(({ name, type }) => `"${name}" ${type}`).join(", ")})`,
  );
  const appender = await connection.createAppender("sheet");
  const append = (value: Value, type: Column["type"]) => {
    if (value === null) appender.appendNull();
    else if (type === "DOUBLE") appender.appendDouble(value as number);
    else if (type === "BOOLEAN") appender.appendBoolean(value as boolean);
    else if (type === "DATE") {
      const days = (value as Date).getTime() / 86_400_000;
      appender.appendDate(new DuckDBDateValue(days));
    } else if (type === "TIMESTAMP") {
      const micros = BigInt((value as Date).getTime()) * BigInt(1_000);
      appender.appendTimestamp(new DuckDBTimestampValue(micros));
    } else appender.appendVarchar(asText(value));
  };
  for (const row of rows) {
    for (let i = 0; i < columns.length; i++) append(row[i], columns[i].type);
    appender.endRow();
  }
  appender.closeSync();
}

/** A value of a column of mixed types, which is text. */
export const asText = (value: Exclude<Value, null>) =>
  value instanceof Date
    ? value.toISOString().replace("T00:00:00.000Z", "")
    : String(value);

async function run(
  connection: DuckDBConnection,
  sql: string,
): Promise<QueryResult> {
  if (sql.length > MAX_SQL) {
    throw new Error(`The query is over ${MAX_SQL} characters.`);
  }
  let timedOut = false;
  // Repeated, because an interrupt between 2 statements stops neither.
  const timer = setInterval(() => {
    timedOut = true;
    connection.interrupt();
  }, TIMEOUT_MS);
  try {
    await check(connection, sql);
    // A SELECT can hold an INSERT in its WITH; here it can't write.
    await connection.run("begin transaction read only");
    const reader = await connection.streamAndReadUntil(sql, MAX_ROWS + 1);
    const all = reader.getRowsJson();
    const rows: ResultCell[][] = [];
    let left = MAX_TEXT;
    for (const row of all.slice(0, MAX_ROWS)) {
      const cells = row.map(cellOf);
      left -= cells.reduce<number>((n, c) => n + String(c).length, 0);
      if (left < 0) break;
      rows.push(cells);
    }
    return {
      columns: reader.columnNames(),
      rows,
      more: all.length > rows.length,
    };
  } catch (error) {
    if (timedOut) {
      throw new Error(
        `The query ran for over ${TIMEOUT_MS / 1000} seconds and was stopped.`,
      );
    }
    throw error;
  } finally {
    clearInterval(timer);
  }
}

function cellOf(value: unknown): ResultCell {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return value;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > MAX_CELL ? `${text.slice(0, MAX_CELL)}…` : text;
}

const Parsed = z.union([
  z.object({ error: z.literal(true), error_message: z.string() }),
  z.object({ error: z.literal(false), statements: z.array(z.unknown()) }),
]);

/**
 * Throws unless the SQL is one SELECT of only the listed functions and types.
 * json_serialize_sql gives the tree DuckDB's parser made, and takes only
 * SELECTs, so nothing here guesses at SQL with a regular expression.
 */
async function check(connection: DuckDBConnection, sql: string) {
  const reader = await connection.runAndReadAll(
    "select json_serialize_sql($1::varchar)::varchar",
    [sql],
  );
  const parsed = Parsed.parse(JSON.parse(String(reader.getRows()[0][0])));
  if (parsed.error && !parsed.error_message.startsWith("Only SELECT")) {
    throw new Error(parsed.error_message);
  }
  if (parsed.error || parsed.statements.length !== 1) {
    throw new Error("Only one SELECT statement can run here.");
  }
  checkNames(parsed.statements);
}

/** Checks every function called and type named, wherever it is in the tree. */
function checkNames(node: unknown) {
  if (typeof node !== "object" || node === null) return;
  for (const [key, value] of Object.entries(node)) {
    if (typeof value !== "string") checkNames(value);
    else if (key === "function_name" && !FUNCTIONS.has(value.toLowerCase())) {
      throw new Error(`The function ${value} isn't available here.`);
    } else if (key === "type_name" && !TYPES.has(value.toLowerCase())) {
      throw new Error(`The type ${value} isn't available here.`);
    }
  }
}
