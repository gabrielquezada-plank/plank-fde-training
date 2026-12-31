// pnpm load [--paid] [--scale <share>]: floods the document queue with one
// noisy sender and measures whether 4 others still get their turn. It runs a
// built app, an Inngest dev server and a database of its own on this machine,
// and removes the database at the end. A stand-in answers for the model, for
// free; --paid sends the documents to Haiku on the API key.

import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import { createConnection } from "node:net";
import { openSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import postgres from "postgres";

import { pdfOf } from "@/lib/fixtures/pdf";
import { invoice, isDone, type Outcome, plan, tally } from "@/lib/load";

const USAGE = "Usage: pnpm load [--paid] [--scale <0.01 to 1>] [--help]";
const HELP = `${USAGE}

Sends 500 made-up documents, 300 of them from one noisy sender and 100 of those
broken, and prints how long each sender waited. It needs Postgres on this
machine. Free, with a stand-in for the model that is about 5 times faster.
--paid reads them with Haiku on the API key: about $0.20 and 6 minutes, or a
share of that with --scale (0.04 is 20 documents).`;

/** Its own, so it never meets pnpm dev and pnpm inngest. */
const PORTS = { app: 3100, model: 3199, inngest: 8388 };
const HERE = "postgres://localhost";
/** Then what is unfinished is reported, not waited for. */
const MINUTES = 15;

const children: ChildProcess[] = [];
/** Set by Ctrl+C: the waits below end, and run() cleans up. */
let stopped = false;

/** Starts a program in a group of its own, so stopping it stops its children. */
function start(log: string, command: string, ...args: string[]) {
  const out = openSync(log, "a");
  const child = spawn(command, args, {
    detached: true,
    stdio: ["ignore", out, out],
  });
  children.push(child);
  return child;
}

function stopAll() {
  for (const { pid, exitCode } of children) {
    if (!pid || exitCode !== null) continue;
    try {
      process.kill(-pid);
    } catch {
      // It has already stopped.
    }
  }
}

const inUse = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = createConnection(port, "localhost");
    socket.once("connect", () => resolve(socket.destroy() && true));
    socket.once("error", () => resolve(false));
  });

/** Waits for a page to answer as it should. A request that hangs counts as no. */
async function until(
  what: string,
  url: string,
  ready: (page: Response) => boolean | Promise<boolean>,
) {
  const end = Date.now() + 60_000;
  while (Date.now() < end && !stopped) {
    try {
      const page = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      if (await ready(page)) return;
    } catch {
      // Not up yet.
    }
    await sleep(500);
  }
  throw new Error(`${what} didn't start in a minute.`);
}

/** Answers as the model would: an invoice, or a refusal of any PDF file. */
function standIn() {
  const text = (value: object) => [
    { type: "text", text: JSON.stringify(value) },
  ];
  const data = {
    vendor: {
      name: "Meridian Pallets LLC",
      address: null,
      email: null,
      phone: null,
    },
    number: "MP-1000",
    issued: "2026-12-01",
    due: "2026-12-31",
    currency: "USD",
    lines: [
      { description: "Pallet", quantity: 1, unitPrice: 165, amount: 165 },
    ],
    subtotal: 165,
    tax: 0,
    total: 165,
    terms: "Net 30",
  };
  const confidence = Object.keys(data).map((field) => ({ field, score: 0.9 }));
  return createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", async () => {
      response.setHeader("content-type", "application/json");
      // Good documents arrive as their text; only a broken one as a file.
      if (body.includes('"type":"document"')) {
        const message = "The PDF specified was not valid.";
        const error = { type: "invalid_request_error", message };
        response.statusCode = 400;
        return response.end(JSON.stringify({ type: "error", error }));
      }
      const first = body.includes("You sort incoming documents");
      await sleep(first ? 140 : 290);
      response.end(
        JSON.stringify({
          id: "stand-in",
          type: "message",
          role: "assistant",
          model: "claude-haiku-5-5",
          content: text(first ? { kind: "invoice" } : { data, confidence }),
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: { input_tokens: 0, output_tokens: 0 },
        }),
      );
    });
  }).listen(PORTS.model);
}

async function run(paid: boolean, scale: number) {
  if (paid && !process.env.ANTHROPIC_API_KEY) {
    throw new Error("Set ANTHROPIC_API_KEY to use --paid.");
  }
  for (const port of Object.values(PORTS)) {
    if (await inUse(port)) throw new Error(`Port ${port} is in use.`);
  }
  const id = new Date().toISOString().slice(11, 19).replaceAll(":", "");
  const database = `workbot_load_${id}`;
  const logs = await mkdtemp(join(tmpdir(), "workbot-load-"));
  // For this process and the ones it starts. An empty value also hides the
  // one in .env.local: nothing here may reach a customer's or a paid service.
  Object.assign(process.env, {
    DATABASE_URL: `${HERE}/${database}`,
    CUSTOMER: "fieldstone-supply",
    INNGEST_DEV: `http://localhost:${PORTS.inngest}`,
    INNGEST_EVENT_KEY: "",
    INNGEST_SIGNING_KEY: "",
    ANTHROPIC_BASE_URL: paid
      ? "https://api.anthropic.com/v1"
      : `http://localhost:${PORTS.model}/v1`,
    ...(!paid && { ANTHROPIC_API_KEY: "stand-in" }),
    ...Object.fromEntries(
      ["GITHUB_TOKEN", "OUTAGE", "POSTHOG_KEY", "ROUTES", "VERCEL_ENV"].map(
        (name) => [name, ""],
      ),
    ),
  });

  const admin = postgres(`${HERE}/postgres`, { max: 1, onnotice: () => {} });
  const model = paid ? undefined : standIn();
  await admin.unsafe(`create database ${database}`);
  try {
    console.log(`Building the app. Logs: ${logs}`);
    const next = "node_modules/next/dist/bin/next";
    const build = start(join(logs, "build.log"), "node", next, "build");
    const code = await new Promise((done) => build.once("exit", done));
    if (code !== 0) throw new Error("The build failed. See build.log.");
    start(
      join(logs, "app.log"),
      ...(["node", next, "start", "-p", String(PORTS.app)] as const),
    );
    const app = `http://localhost:${PORTS.app}`;
    await until("The app", `${app}/api/health`, (page) => page.ok);
    start(
      join(logs, "inngest.log"),
      "node_modules/.bin/inngest-cli",
      ...["dev", "--no-discovery", "-u", `${app}/api/inngest`],
      ...["-p", String(PORTS.inngest), "--connect-gateway-port", "8389"],
      ...["--connect-gateway-grpc-port", "50062"],
      ...["--connect-executor-grpc-port", "50063"],
    );
    await until(
      "Inngest",
      `http://localhost:${PORTS.inngest}/dev`,
      async (page) =>
        ((await page.json()) as { functions: [] }).functions.length > 0,
    );
    return await flood(id, plan(scale), paid);
  } finally {
    stopAll();
    model?.close();
    await admin.unsafe(`drop database ${database} with (force)`);
    await admin.end();
  }
}

/** Queues every document, waits for them all, and prints what happened. */
async function flood(
  id: string,
  senders: ReturnType<typeof plan>,
  paid: boolean,
) {
  // Loaded here: these read the environment set above when they load.
  const { createUser } = await import("@/lib/auth");
  const { query } = await import("@/lib/db");
  const inbox = await import("@/lib/inbox");
  const { userKey } = await import("@/lib/rate-limit");

  const started = Date.now();
  const names = new Map<string, string>();
  let n = 0;
  for (const { name, good, broken } of senders) {
    const user = await createUser({
      name: `load-${id}-${name}`,
      kind: "service",
      role: "agent",
    });
    const uploader = userKey(user);
    names.set(uploader, name);
    const documents = Array.from({ length: good + broken }, (_, i) => {
      // Broken ones are spread among the good, 1 after every 2.
      const bad = broken > 0 && i % 3 === 2 && (i + 1) / 3 <= broken;
      n++;
      return {
        name: `${bad ? "broken" : "good"}-${n}.pdf`,
        mediaType: "application/pdf" as const,
        bytes: bad
          ? new TextEncoder().encode(`%PDF-1.7\n% broken ${n}\n%%EOF`)
          : new Uint8Array(pdfOf(invoice(n))),
        uploader,
      };
    });
    const items = await Promise.all(documents.map(inbox.receive));
    if (
      !(await inbox.start(
        items.map((item) => item.id),
        uploader,
      ))
    ) {
      throw new Error("Inngest didn't take the documents.");
    }
  }
  console.log(`${n} documents queued in ${(Date.now() - started) / 1000} s.`);

  const read = async (): Promise<Outcome[]> =>
    (
      await query<Outcome & { uploader: string }>(
        `select uploader, name like 'broken-%' as broken, status,
           extract(epoch from updated_at - created_at)::float8 as seconds,
           (select count(*)::int from dead_letters
            where event->>'id' = inbox.id::text) as letters
         from inbox`,
      )
    ).map((row) => ({ ...row, sender: names.get(row.uploader)! }));
  let outcomes = await read();
  const end = Date.now() + MINUTES * 60_000;
  for (let i = 1; Date.now() < end; i++) {
    const left = outcomes.filter(({ status }) => !isDone(status)).length;
    if (left === 0) break;
    if (stopped) throw new Error("Stopped.");
    if (i % 30 === 0) console.log(`  ${left} left`);
    await sleep(1000);
    outcomes = await read();
  }

  const { table, problems } = tally(senders, outcomes);
  const errors = await query<{ error: string; count: number }>(
    "select error, count(*)::int as count from dead_letters group by 1",
  );
  const [calls] = await query<Record<string, number>>(
    `select count(*)::int as calls, coalesce(sum(dollars), 0)::float8 as dollars,
       (count(*) filter (where error ilike '%rate limit%'))::int as limited,
       (count(*) filter (where error ilike '%overloaded%'))::int as overloaded
     from traces`,
  );
  const [{ seconds }] = await query<{ seconds: number }>(
    `select extract(epoch from max(updated_at) - min(created_at))::float8
       as seconds from inbox`,
  );
  console.log(`\n${table}\n`);
  for (const { error, count } of errors) {
    console.log(`Dead letters, ${count}: ${error}`);
  }
  console.log(
    `${calls.calls} calls to ${paid ? `Haiku, $${calls.dollars.toFixed(4)}` : "the stand-in"}; ${calls.limited} refused by a rate limit, ${calls.overloaded} overloaded. ${seconds.toFixed(0)} s in all.`,
  );
  for (const problem of problems) console.error(`Problem: ${problem}`);
  if (problems.length === 0) {
    console.log("Nothing lost, nothing unfinished, nobody stuck.");
  }
  return problems.length === 0;
}

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  let options;
  try {
    options = parseArgs({
      options: {
        paid: { type: "boolean", default: false },
        scale: { type: "string", default: "1" },
        help: { type: "boolean", short: "h" },
      },
    }).values;
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${USAGE}`);
  }
  if (options.help) return console.log(HELP);
  const scale = Number(options.scale);
  if (!(scale >= 0.01 && scale <= 1)) throw new Error(USAGE);
  process.once("SIGINT", () => {
    stopped = true;
    stopAll();
  });
  if (!(await run(options.paid, scale))) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  // The database's pool would keep the process open.
  .finally(() => process.exit());
