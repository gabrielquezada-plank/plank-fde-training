import { cron } from "inngest";

import { inngest } from "@/inngest/client";
import { type Consumer, CONSUMERS, eventsRequested } from "@/inngest/events";
import { keepLetter } from "@/lib/dead-letters";
import { deliver, deliverOne } from "@/lib/events";

/**
 * Hands the domain events to their consumers, right after a request is filed
 * and every 15 minutes for what that missed. Each consumer goes at its own
 * pace. With a consumer and an id, it gives that one event again, for a letter
 * sent back.
 */
export const deliverEvents = inngest.createFunction(
  {
    id: "deliver-events",
    // One step at a time, so 2 runs never read for one consumer at once.
    concurrency: 1,
    onFailure: (failure) => {
      const { consumer } = failure.event.data.event.data as {
        consumer?: Consumer;
      };
      return keepLetter(consumer ?? "deliver-events", failure);
    },
    // With the ticket sync, which wakes the database at the same minutes.
    triggers: [cron("*/15 * * * *"), eventsRequested],
  },
  async ({ event, step }) => {
    const { consumer, id } = event.data as { consumer?: Consumer; id?: string };
    if (consumer && id) {
      await step.run("again", () => deliverOne(consumer, id));
      return { [consumer]: "done" };
    }
    const ends = await Promise.all(
      CONSUMERS.map(async (consumer) => {
        for (;;) {
          const end = await step.run(consumer, () => deliver(consumer));
          if (end === "failed") await step.sleep(`${consumer}-retry`, "10s");
          else if (end !== "more") return [consumer, end];
        }
      }),
    );
    return Object.fromEntries(ends) as Record<Consumer, "done" | "waiting">;
  },
);
