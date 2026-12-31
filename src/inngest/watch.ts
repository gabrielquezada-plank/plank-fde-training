import { cron } from "inngest";

import { keepLetter, newLetters, SOURCES } from "@/lib/dead-letters";
import { customer } from "@/lib/customer";
import { inngest } from "@/inngest/client";
import { watchRequested } from "@/inngest/events";
import { ALERT_DAILY_DOLLARS } from "@/lib/env";
import { waiting } from "@/lib/events";
import { unreadSince } from "@/lib/inbox";
import { notify } from "@/lib/notify";
import { traceSummary } from "@/lib/tracing";

/** A failure rate over this, in the last hour, is an alert… */
const FAILURE_RATE = 0.1;
/** …but only across at least this many calls, so 1 failure in 2 pages nobody. */
const MIN_CALLS = 10;
/** The windows the watch reads, in hours. */
const FAILURE_WINDOW = 1;
const SPEND_WINDOW = 24;
/** A document or an event unread for longer, in minutes, is worth an alert. */
const QUEUE_MINUTES = 30;

/** What the watch reads from a window of traces. */
type Window = { calls: number; errors: number; dollars: number };

/**
 * The alerts for an hour and a day of traces: a failure rate over 10% across
 * at least 10 calls in the hour, and a day's spend over the budget. Pure, so
 * the rule is tested without the engine.
 */
export function alertsOf(
  hour: Window,
  day: Window,
  budget = ALERT_DAILY_DOLLARS,
): string[] {
  const alerts: string[] = [];
  if (hour.calls >= MIN_CALLS && hour.errors / hour.calls > FAILURE_RATE) {
    alerts.push(
      `${hour.errors} of ${hour.calls} model calls failed in the last hour (${Math.round((hour.errors / hour.calls) * 100)}%).`,
    );
  }
  if (day.dollars > budget) {
    alerts.push(
      `Model spend in the last 24 hours is $${day.dollars.toFixed(2)}, over the $${budget.toFixed(2)} budget.`,
    );
  }
  return alerts;
}

/**
 * The hourly watch over the traces. The check step reads the last hour and
 * the last day and returns the alerts' text; each alert is a step of its own
 * that writes to the outbox for the operations team, so a retry never sends one twice.
 */
export const watch = inngest.createFunction(
  {
    id: "watch",
    concurrency: 1,
    onFailure: (failure) => keepLetter("watch", failure),
    // On the hour, in UTC: Inngest reads a cron in UTC unless it starts with
    // TZ=. watch/requested runs it on demand.
    triggers: [cron("0 * * * *"), watchRequested],
  },
  async ({ step }) => {
    const alerts = await step.run("check", async () => {
      const [hour, day, letters, unread, events] = await Promise.all([
        traceSummary(FAILURE_WINDOW, 0),
        traceSummary(SPEND_WINDOW, 0),
        newLetters(FAILURE_WINDOW),
        unreadSince(QUEUE_MINUTES),
        waiting(QUEUE_MINUTES),
      ]);
      const found = alertsOf(hour, day).map((message) => ({
        message,
        link: "/admin/traces",
      }));
      // One message however many there are.
      if (letters > 0) {
        found.push({
          message: `${letters} ${letters === 1 ? "job" : "jobs"} gave up in the last hour.`,
          link: "/admin/jobs",
        });
      }
      if (unread > 0) {
        found.push({
          message: `${unread} ${unread === 1 ? "document has" : "documents have"} waited over ${QUEUE_MINUTES} minutes to be read.`,
          link: "/admin/inbox",
        });
      }
      for (const { consumer, count } of events) {
        found.push({
          message: `${count} ${count === 1 ? "event has" : "events have"} waited over ${QUEUE_MINUTES} minutes for ${SOURCES[consumer].label}.`,
          link: "/admin/jobs",
        });
      }
      return found;
    });
    for (const [i, { message, link }] of alerts.entries()) {
      await step.run(`alert-${i + 1}`, async () => {
        // The team the customer names for alerts: the outbox labels it,
        // and a mail integration would map it to the on-call addresses.
        await notify(customer.alerts, message, link);
      });
    }
    return { alerts: alerts.length };
  },
);
