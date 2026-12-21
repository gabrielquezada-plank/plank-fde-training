// pnpm eval:generate --task chat|triage|extract --count n: writes n
// candidate cases into content/eval/candidates/, which git ignores, for a
// person to review before any is copied into a set. Chat: one knowledge
// question per customer-facing document not yet in the golden set. Triage:
// messages seeded by the most recent requests, one per team and priority in
// order. Extract: complete documents of each kind in turn, with their
// records. It runs on the generate route with the API key, so it is paid:
// one call per candidate, traced under the tenant eval.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

const USAGE = "Usage: pnpm eval:generate --task chat|triage|extract --count n";
const OUT = join(process.cwd(), "content/eval/candidates");

function argsOf(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: { task: { type: "string" }, count: { type: "string" } },
  });
  const task = (["chat", "triage", "extract"] as const).find(
    (t) => t === values.task,
  );
  if (!task) throw new Error("--task takes chat, triage or extract.");
  const count = Number(values.count);
  if (!Number.isInteger(count) || count < 1 || count > 40) {
    throw new Error("--count takes a whole number from 1 to 40.");
  }
  return { task, count };
}

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  let args: ReturnType<typeof argsOf>;
  try {
    args = argsOf(process.argv.slice(2).filter((a) => a !== "--"));
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : error}\n${USAGE}`,
    );
  }

  // Loaded here, not at the top: these modules need the API key at load time.
  const { query } = await import("@/lib/db");
  const { Golden } = await import("@/lib/eval");
  const { DOCUMENTS_DIR } = await import("@/lib/eval-documents");
  const { chatCandidates, documentCandidates, triageCandidates } =
    await import("@/lib/eval-generate");
  const { customerSections } = await import("@/lib/knowledge-tools");
  const { readKnowledge } = await import("@/lib/knowledge");
  const { modelFor } = await import("@/lib/routing");
  const { withTrace } = await import("@/lib/tracing");

  const model = modelFor("generate");
  await mkdir(OUT, { recursive: true });
  const trace = { tenant: "eval", name: "eval-generate" };
  let written: string;

  if (args.task === "chat") {
    const golden = Golden.parse(
      JSON.parse(
        await readFile(join(process.cwd(), "content/eval/golden.json"), "utf8"),
      ),
    );
    const ids = new Set(golden.map((c) => c.id));
    const docs = (await readKnowledge())
      .filter((d) =>
        (customerSections as readonly string[]).includes(d.section),
      )
      .filter((d) => !ids.has(d.slug) && !ids.has(`doc-${d.slug}`))
      .slice(0, args.count);
    const cases = await withTrace(trace, () => chatCandidates(docs, model));
    written = join(OUT, "chat.json");
    await writeFile(written, `${JSON.stringify(cases, null, 2)}\n`);
  } else if (args.task === "triage") {
    const requests = await query<{ title: string; details: string }>(
      `select title, details from requests where details <> ''
       order by created_at desc limit $1`,
      [args.count],
    );
    const cases = await withTrace(trace, () =>
      triageCandidates(requests, args.count, model),
    );
    written = join(OUT, "intake.json");
    await writeFile(written, `${JSON.stringify(cases, null, 2)}\n`);
  } else {
    const expected = JSON.parse(
      await readFile(join(DOCUMENTS_DIR, "expected.json"), "utf8"),
    );
    const docs = await withTrace(trace, () =>
      documentCandidates(args.count, Object.keys(expected), model),
    );
    const dir = join(OUT, "documents");
    await mkdir(dir, { recursive: true });
    for (const doc of docs) await writeFile(join(dir, doc.file), doc.content);
    written = join(dir, "expected.json");
    await writeFile(
      written,
      `${JSON.stringify(
        Object.fromEntries(
          docs.map((d) => [
            d.file,
            { kind: d.kind, fields: d.fields, source: "synthetic" },
          ]),
        ),
        null,
        2,
      )}\n`,
    );
  }
  console.log(`Wrote ${args.count} ${args.task} candidates to ${written}.`);
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
