import { cron } from "inngest";

import { inngest } from "@/inngest/client";
import { remindersRequested } from "@/inngest/events";
import { keepLetter } from "@/lib/dead-letters";
import { waitingSince } from "@/lib/inbox";
import { notify, REVIEWERS } from "@/lib/notify";
import { staleRequests, TEAM_LABELS } from "@/lib/requests";

/** A review waits this long before the reviewers are nudged. */
export const REVIEW_HOURS = 24;
/** An open request waits this long before its team is checked in with. */
export const STALE_DAYS = 7;

/**
 * The morning reminders: nudge the reviewers about each document that has
 * waited more than a day, and check in with the team of each request open
 * more than a week. Each message is a step of its own, so a retry never
 * sends one twice. The steps return ids, not rows.
 */
export const reminders = inngest.createFunction(
  {
    id: "reminders",
    concurrency: 1,
    onFailure: (failure) => keepLetter("reminders", failure),
    // 09:00 UTC every day: Inngest reads a cron in UTC unless it starts
    // with TZ=. The admin inbox's button sends reminders/requested.
    triggers: [cron("0 9 * * *"), remindersRequested],
  },
  async ({ step }) => {
    const waiting = await step.run("find-waiting", async () =>
      (await waitingSince(REVIEW_HOURS)).map(({ id, name, review }) => ({
        id,
        name,
        review: review ?? [],
      })),
    );
    for (const item of waiting) {
      // A review that names no fields ends in a full stop, not a checklist.
      const ask =
        item.review.length > 0 ? `: check ${item.review.join(", ")}` : ".";
      await step.run(`remind-${item.id}`, async () => {
        await notify(
          REVIEWERS,
          `${item.name} has waited over a day for review${ask}`,
          "/admin/inbox",
        );
      });
    }

    const stale = await step.run("find-stale", async () =>
      (await staleRequests(STALE_DAYS)).map(({ id, title, team }) => ({
        id,
        title,
        team,
      })),
    );
    for (const request of stale) {
      // The team is the recipient; a mail integration maps it to addresses.
      await step.run(`check-in-${request.id}`, async () => {
        await notify(
          request.team,
          `"${request.title}" has been open over a week. Is ${TEAM_LABELS[request.team]} still on it?`,
          `/requests/${request.id}`,
        );
      });
    }

    return { reminded: waiting.length, checkedIn: stale.length };
  },
);
