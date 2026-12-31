import { io } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { Suspense } from "react";

import { POSTHOG_HOST, POSTHOG_KEY } from "@/lib/env";
import { visitorId } from "@/lib/visitor";

/**
 * src/proxy.ts sets this request header to the request's method, replacing
 * any value the client sent, so a render can tell a visit (GET) from the
 * re-render that answers a Server Action (POST).
 */
export const METHOD_HEADER = "x-workbot-method";

/** Event properties name records, such as requestId and team. */
export type Properties = Record<string, string | number | boolean | null>;

/** Sends one event to PostHog now, and returns its answer. */
export function capture(
  event: string,
  visitor: string | null,
  properties: Properties,
  timestamp: Date,
): Promise<Response> {
  return fetch(`${POSTHOG_HOST}/i/v0/e/`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: POSTHOG_KEY,
      event,
      // PostHog needs a distinct id, so an unknown caller is "anonymous" here.
      // Only analytics does this: visitorId() itself never invents an id.
      distinct_id: visitor ?? "anonymous",
      properties,
      timestamp: timestamp.toISOString(),
    }),
    signal: AbortSignal.timeout(10_000),
  });
}

/**
 * Sends one event to PostHog, after the response has gone out, as the visitor
 * in the visitor cookie. Name events in snake_case, such as request_submitted.
 * Without POSTHOG_KEY it does nothing, so local runs and tests send nothing.
 *
 * Call it from a Server Action, a Route Handler or a Server Component inside a
 * Suspense boundary: it reads the cookie before after(), because a Server
 * Component cannot read request data inside after().
 */
export async function track(
  event: string,
  properties: Properties = {},
  options: {
    /**
     * A page view counts only for a visit: after a Server Action, refresh()
     * re-renders the page in the same POST, which is not a new view.
     */
    pageView?: boolean;
  } = {},
): Promise<void> {
  if (!POSTHOG_KEY) return;
  if (
    options.pageView &&
    (await headers()).get(METHOD_HEADER)?.toUpperCase() === "POST"
  ) {
    return;
  }
  const visitor = (await visitorId()) ?? null;
  const timestamp = new Date();

  after(async () => {
    try {
      const response = await capture(event, visitor, properties, timestamp);
      if (!response.ok) {
        console.error(`PostHog rejected ${event}: ${response.status}`);
      }
    } catch (error) {
      // Analytics must never break a page or an action.
      console.error(`PostHog did not receive ${event}`, error);
    }
  });
}

async function SendEvent(props: { event: string; properties?: Properties }) {
  // With analytics off the page stays fully prerendered.
  if (!POSTHOG_KEY) return null;
  // A page view belongs to a request, never to the prerendered shell. io()
  // suspends during prerendering, so nothing below runs until a visit.
  await io();
  await track(props.event, props.properties, { pageView: true });
  return null;
}

/**
 * Sends a page-view event when the page renders. It reads the visitor cookie,
 * which is request data, so it sits in its own Suspense boundary and the rest
 * of the page stays in the static shell.
 */
export function Track(props: { event: string; properties?: Properties }) {
  return (
    <Suspense fallback={null}>
      <SendEvent {...props} />
    </Suspense>
  );
}
