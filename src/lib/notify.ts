import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";

/**
 * The outbox: what WorkBot would send by mail or chat. Nothing is delivered
 * yet; an integration would read these rows and send them, mapping each
 * recipient (reviewers, a team, an uploader) to its addresses.
 */

export const Notification = z.object({
  id: z.uuid(),
  recipient: z.string(),
  message: z.string(),
  link: z.string().nullable(),
  createdAt: z
    .union([z.iso.datetime(), z.date()])
    .transform((value) =>
      typeof value === "string" ? value : value.toISOString(),
    ),
});
export type Notification = z.output<typeof Notification>;

const COLUMNS = `id, recipient, message, link, created_at as "createdAt"`;

/** The reviewers, as one recipient: WorkBot has no accounts to address. */
export const REVIEWERS = "reviewers";

export async function notify(
  recipient: string,
  message: string,
  link?: string,
): Promise<Notification> {
  const rows = await query(
    `insert into notifications (recipient, message, link)
     values ($1, $2, $3) returning ${COLUMNS}`,
    [recipient, message, link ?? null],
  );
  return Notification.parse(rows[0]);
}

/** The newest messages first. */
export async function listNotifications(limit = 50): Promise<Notification[]> {
  await io();
  const rows = await query(
    `select ${COLUMNS} from notifications
     order by created_at desc, id desc limit $1`,
    [limit],
  );
  return rows.map((row) => Notification.parse(row));
}
