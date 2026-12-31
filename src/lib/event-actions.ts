"use server";

import { inngest } from "@/inngest/client";
import { eventsRequested } from "@/inngest/events";
import { requireUser } from "@/lib/auth";
import { logError } from "@/lib/redact";

export type DispatchState = { message?: string; error?: string };

/** Delivers the waiting events now. Only admins. */
export async function dispatchEvents(): Promise<DispatchState> {
  await requireUser("admin");
  try {
    await inngest.send(eventsRequested.create({}));
  } catch (error) {
    logError("Could not dispatch the events:", error);
    return { error: "The workflow engine didn't take it. Try again." };
  }
  return { message: "Started. Reload in a few seconds to see it." };
}
