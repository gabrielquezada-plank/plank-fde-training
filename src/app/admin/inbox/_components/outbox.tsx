import Link from "next/link";

import { timeOf } from "@/app/admin/inbox/_components/inbox-table";
import { listNotifications, REVIEWERS } from "@/lib/notify";
import { TEAM_LABELS, TEAMS } from "@/lib/requests";
import { requireUser } from "@/lib/auth";

/** Reviewers, a team, or else the uploader the notice is for. */
function recipientLabel(recipient: string): string {
  if (recipient === REVIEWERS) return "Reviewers";
  if ((TEAMS as readonly string[]).includes(recipient)) {
    return TEAM_LABELS[recipient as (typeof TEAMS)[number]];
  }
  return "Uploader";
}

/** What the workflows and the reminders would send, newest first. */
export async function Outbox() {
  await requireUser("viewer");
  const notifications = await listNotifications();
  if (notifications.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing sent yet.</p>;
  }
  return (
    <ul className="divide-y rounded-xl border">
      {notifications.map((notification) => (
        <li
          key={notification.id}
          className="grid grid-cols-[7rem_1fr_auto] items-start gap-4 px-3 py-3 text-sm"
        >
          <span className="text-muted-foreground">
            {recipientLabel(notification.recipient)}
          </span>
          {notification.link ? (
            <Link
              href={notification.link}
              className="underline underline-offset-4"
            >
              {notification.message}
            </Link>
          ) : (
            <span>{notification.message}</span>
          )}
          <time
            dateTime={notification.createdAt}
            className="text-muted-foreground tabular-nums"
          >
            {timeOf(notification.createdAt)}
          </time>
        </li>
      ))}
    </ul>
  );
}
