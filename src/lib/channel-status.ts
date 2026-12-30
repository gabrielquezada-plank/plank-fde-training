import type { Channel } from "@/lib/channel-model";
import { customer } from "@/lib/customer";
import {
  APP_URL,
  INNGEST_EVENT_KEY,
  INNGEST_SIGNING_KEY,
  SLACK_BOT_TOKEN,
  SLACK_SIGNING_SECRET,
  TWILIO_ACCOUNT_SID,
  TWILIO_AUTH_TOKEN,
  VERCEL_ENV,
} from "@/lib/env";

const DEPLOYED = VERCEL_ENV === "production" || VERCEL_ENV === "preview";

/**
 * What each channel still needs before it can answer, by name and never by
 * value. Nothing missing means it is set up, not that it was ever tried.
 */
export function missingFor(channel: Exclude<Channel, "web">): string[] {
  const needs: Record<string, unknown> =
    channel === "slack"
      ? { SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET }
      : {
          APP_URL,
          TWILIO_ACCOUNT_SID,
          TWILIO_AUTH_TOKEN,
          [`numbers.${channel} in the customer's file`]:
            customer.numbers[channel],
          // On this machine the dev server runs the workflow, without keys.
          ...(DEPLOYED ? { INNGEST_EVENT_KEY, INNGEST_SIGNING_KEY } : {}),
        };
  return Object.keys(needs).filter((name) => !needs[name]);
}
