// pnpm realtime [--port <n>] [--host <address>]: the WebSocket server of live
// calls, for /voice and /admin/calls. It stays up until Ctrl+C.

import { parseArgs } from "node:util";

import {
  CUSTOMER,
  DATABASE_URL,
  REALTIME_DATABASE_URL,
  REALTIME_ORIGINS,
} from "@/lib/env";
import { startRealtime } from "@/lib/realtime";

const USAGE = "Usage: pnpm realtime [--port <3301>] [--host <localhost>]";

async function main() {
  const { values } = parseArgs({
    options: {
      port: { type: "string", default: "3301" },
      host: { type: "string", default: "localhost" },
      help: { type: "boolean" },
    },
  });
  if (values.help) return console.log(USAGE);
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(USAGE);
  }
  const database = REALTIME_DATABASE_URL ?? DATABASE_URL;
  if (!database?.startsWith("postgres")) {
    throw new Error(
      "Live calls need a Postgres server: set DATABASE_URL to a postgres:// address. The embedded database opens in one process only.",
    );
  }
  if (new URL(database).hostname.includes("-pooler")) {
    throw new Error(
      "This is a pooled address, which can't listen. Set REALTIME_DATABASE_URL to the database's direct address.",
    );
  }
  const server = await startRealtime({
    port,
    host: values.host,
    database,
    origins: REALTIME_ORIGINS,
  });
  console.log(
    `Live calls of ${CUSTOMER} at ws://${values.host}:${port}, for pages at ${REALTIME_ORIGINS.join(", ")}. Ctrl+C stops it.`,
  );
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void server.close().then(() => process.exit(0)));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
