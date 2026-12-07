import { connection } from "next/server";

import { commit } from "@/lib/config";

export async function GET() {
  // Without this, Cache Components prerenders the handler at build time and
  // the health check reports build-time values instead of the running app's.
  await connection();
  return Response.json({ status: "ok", commit });
}
