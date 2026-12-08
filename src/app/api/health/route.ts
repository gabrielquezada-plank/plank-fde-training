import { connection } from "next/server";

import { commit } from "@/lib/config";
import { query } from "@/lib/db";

export async function GET() {
  // Without this, Cache Components prerenders the handler at build time and
  // the health check reports build-time values instead of the running app's.
  await connection();
  try {
    await query("select 1");
    return Response.json({ status: "ok", commit, database: "ok" });
  } catch (error) {
    console.error("Health check: database unreachable", error);
    return Response.json(
      { status: "error", commit, database: "unreachable" },
      { status: 503 },
    );
  }
}
