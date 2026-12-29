// pnpm formats [--set invoices|contracts|sheet] [--save <dir>]: measures each
// way WorkBot reads a file, on made-up documents: 10 invoices as typed and
// scanned PDFs, 10 Word contracts and 5 questions on a 50,000-row export.
// Chrome prints the PDFs. It is paid: about 90 Haiku calls on the API key.
// --save writes the files and calls no model, so it is free. The traces go to
// a database in memory (package.json), and nothing is filed.

import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import type { Row } from "@/lib/extract-eval";
import type { Case } from "@/lib/formats";

const SETS = ["invoices", "contracts", "sheet"] as const;
type SetName = (typeof SETS)[number];
const USAGE = `Usage: pnpm formats [--set ${SETS.join("|")}] [--save <dir>] [--help]`;
const HELP = `${USAGE}

Reads 10 invoices 3 ways, 10 Word contracts, and answers 5 questions about a
50,000-row export, then prints what each path got right, cost and took. It is
paid: about 90 Haiku calls on the API key, or fewer with --set. --save writes
the files to a new or empty folder instead, and is free.`;

/** Calls made at once: enough to finish in a minute, few enough to be polite. */
const LANES = 4;

/** Runs work over the list, a few at a time, and keeps the list's order. */
async function inLanes<T, R>(
  list: T[],
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  const queue = list.entries();
  await Promise.all(
    Array.from({ length: LANES }, async () => {
      for (const [i, item] of queue) results[i] = await work(item);
    }),
  );
  return results;
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

async function save(dir: string) {
  const { contracts, invoices, sales } = await import("@/lib/formats");
  await mkdir(dir, { recursive: true });
  if ((await readdir(dir)).length > 0) {
    throw new Error(`${dir} has files in it. Name a new or empty folder.`);
  }
  const { typed, scans } = await invoices();
  const files = [...typed, ...scans, ...(await contracts())].map(
    ({ file, given }) => ({ file, data: given.data }),
  );
  files.push({ file: "sales-2025.xlsx", data: sales() });
  for (const { file, data } of files) {
    await writeFile(join(dir, file), data, { flag: "wx" });
  }
  console.log(`${files.length} files written to ${dir}. No model was called.`);
}

async function measure(only?: SetName) {
  // Loaded here, not at the top: these modules need the API key at load time,
  // and --help and usage errors must not need it.
  const { ask } = await import("@/lib/ask-sheet");
  const { withTrace } = await import("@/lib/caller");
  const { evaluate } = await import("@/lib/extract-eval");
  const { answers, contracts, differences, invoices, questions, sales } =
    await import("@/lib/formats");
  const { modelFor } = await import("@/lib/routing");
  const { readSheet } = await import("@/lib/sheets");
  const { spend } = await import("@/lib/tracing");

  const started = new Date();
  const table: string[] = [];
  const notes: string[] = [];
  let failed = 0;

  /** Adds a table row, with the cost and time of the calls under this name. */
  const report = async (
    name: string,
    paths: string,
    scores: { right: number; scored: number }[],
  ) => {
    const bill = await spend({ caller: "formats", name }, started);
    const right = scores.reduce((sum, s) => sum + s.right, 0);
    const scored = scores.reduce((sum, s) => sum + s.scored, 0);
    const mean =
      scores.reduce((sum, s) => sum + s.right / s.scored, 0) / scores.length;
    table.push(
      `| ${name} | ${paths} | ${right} of ${scored} | ${mean.toFixed(3)} | $${(bill.dollars / scores.length).toFixed(5)} | ${bill.p95 === null ? "—" : `${(bill.p95 / 1000).toFixed(1)} s`} | ${bill.calls} |`,
    );
  };

  /** Reads each document one way. A failure scores 0 and stays in the mean. */
  const read = async (name: string, cases: Case[], force?: "file") => {
    const rows = await inLanes(cases, async (item): Promise<Row | null> => {
      try {
        return await withTrace({ caller: "formats", name }, () =>
          evaluate(item.file, item.given, item, modelFor("extract"), force),
        );
      } catch (error) {
        failed += 1;
        notes.push(`- ${name}, ${item.file}: FAILED, ${messageOf(error)}`);
        return null;
      }
    });
    const paths = Map.groupBy(rows, (row) => row?.path ?? "failed");
    await report(
      name,
      [...paths].map(([path, { length }]) => `${path} ${length}`).join(", "),
      rows.map((row, i) => ({
        right: row?.right ?? 0,
        scored: Object.keys(cases[i].fields).length,
      })),
    );
    rows.forEach((row, i) => {
      if (row && row.classified !== row.expected) {
        notes.push(`- ${name}, ${row.file}: sorted as ${row.classified}`);
      }
      for (const [field, value] of Object.entries(row?.got ?? {})) {
        notes.push(
          `- ${name}, ${cases[i].file} ${field}: ${JSON.stringify(value)} (expected ${JSON.stringify(cases[i].fields[field])})`,
        );
      }
    });
    const tokens = rows.reduce((n, r) => n + (r?.usage.inputTokens ?? 0), 0);
    console.log(
      `${name}: done, ${Math.round(tokens / cases.length)} tokens in per document`,
    );
    return rows;
  };

  if (!only || only === "invoices") {
    const { typed, scans } = await invoices();
    const asText = await read("Typed PDF, as WorkBot sends it", typed);
    const asFile = await read("Typed PDF, as the file", typed, "file");
    await read("Scanned PDF, as WorkBot sends it", scans);
    console.log("\nWhere the text and the file disagree, over every field:");
    let count = 0;
    asText.forEach((row, i) => {
      const other = asFile[i];
      if (!row || !other) return;
      for (const { field, text, file } of differences(row.data, other.data)) {
        count += 1;
        console.log(
          `- ${row.file} ${field}: text ${JSON.stringify(text)}, file ${JSON.stringify(file)}`,
        );
      }
    });
    console.log(`${count} in all.\n`);
  }

  if (!only || only === "contracts") {
    await read("Word contract", await contracts());
  }

  if (!only || only === "sheet") {
    const name = "Question on a sheet";
    const sheet = readSheet(sales());
    const asked = questions();
    const scores = await inLanes(asked, async (question) => {
      try {
        const { answer, stopped, queries } = await withTrace(
          { caller: "formats", name },
          () => ask(sheet, question.question, modelFor("analyze")),
        );
        const right = answers(answer, question);
        const found = [question.name, question.figure.toFixed(2)]
          .filter(Boolean)
          .join(", ");
        console.log(
          `- ${right ? "right" : "WRONG"}: ${question.question}\n  code: ${found}\n  answer: ${answer ?? `none, stopped by ${stopped}`} (${queries.length} queries, ${queries.filter((q) => "error" in q).length} refused)`,
        );
        return { right: Number(right), scored: 1 };
      } catch (error) {
        failed += 1;
        notes.push(`- ${question.question}: FAILED, ${messageOf(error)}`);
        return { right: 0, scored: 1 };
      }
    });
    await report(name, "SQL", scores);
  }

  console.log(
    `\n| Read as | Path | Right | Mean | $ each | p95 a call | Calls |\n| --- | --- | ---: | ---: | ---: | ---: | ---: |\n${table.join("\n")}`,
  );
  console.log(
    notes.length
      ? `\nWrong, missorted or failed:\n${notes.join("\n")}`
      : "\nNothing was wrong, missorted or failed.",
  );
  if (failed > 0) throw new Error(`${failed} readings failed.`);
}

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  let values: { set?: string; save?: string; help?: boolean };
  try {
    ({ values } = parseArgs({
      allowPositionals: false,
      options: {
        set: { type: "string" },
        save: { type: "string" },
        help: { type: "boolean" },
      },
    }));
  } catch (error) {
    throw new Error(`${messageOf(error)}\n${USAGE}`);
  }
  if (values.help) return console.log(HELP);
  const only = SETS.find((set) => set === values.set);
  if (values.set !== undefined && !only) {
    throw new Error(`--set takes ${SETS.join(", ")}.\n${USAGE}`);
  }
  if (values.save !== undefined) {
    if (!values.save || only) {
      throw new Error(`--save takes a folder, and no --set.\n${USAGE}`);
    }
    return save(values.save);
  }
  const { asOperator } = await import("@/lib/caller");
  await asOperator(() => measure(only));
}

// Exit explicitly: the database keeps the process alive.
main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(messageOf(error));
    process.exit(1);
  },
);
