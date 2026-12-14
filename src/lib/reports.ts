import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";

/**
 * The analyst's reports, filed on the request they answer, so whoever picks
 * up the ticket finds the research there.
 */

const Finding = z.object({ text: z.string(), source: z.string() });

export const Report = z.object({
  id: z.uuid(),
  requestId: z.uuid(),
  report: z.string(),
  // jsonb: both drivers return it parsed, so this checks its shape only.
  findings: z.array(Finding),
  dollars: z.number(),
  createdAt: z
    .union([z.iso.datetime(), z.date()])
    .transform((value) =>
      typeof value === "string" ? value : value.toISOString(),
    ),
});
export type Report = z.output<typeof Report>;

const COLUMNS = `id, request_id as "requestId", report, findings, dollars,
  created_at as "createdAt"`;

/**
 * Files a report on a request. The findings go in as JSON text cast through
 * text: postgres.js encodes a value bound to a jsonb parameter itself, so
 * text bound straight to jsonb would be stored as one JSON string.
 */
export async function saveReport(input: {
  requestId: string;
  report: string;
  findings: z.input<typeof Finding>[];
  dollars: number;
}): Promise<Report> {
  const rows = await query(
    `insert into reports (request_id, report, findings, dollars)
     values ($1, $2, $3::text::jsonb, $4)
     returning ${COLUMNS}`,
    [
      input.requestId,
      input.report,
      JSON.stringify(input.findings),
      input.dollars,
    ],
  );
  return Report.parse(rows[0]);
}

/**
 * A request's newest report, or undefined when it has none. Runs at request
 * time, never in the static shell.
 */
export async function latestReport(
  requestId: string,
): Promise<Report | undefined> {
  await io();
  // An id that isn't a UUID has no reports, and would fail the query.
  if (!z.uuid().safeParse(requestId).success) return undefined;
  const rows = await query(
    `select ${COLUMNS} from reports
     where request_id = $1
     order by created_at desc, id desc
     limit 1`,
    [requestId],
  );
  return rows.length ? Report.parse(rows[0]) : undefined;
}
