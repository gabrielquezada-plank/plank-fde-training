import { Inngest } from "inngest";

import { INNGEST_EVENT_KEY, INNGEST_SIGNING_KEY } from "@/lib/env";

/**
 * WorkBot's client for the workflow engine. The app serves its functions at
 * /api/inngest, and the engine runs them: the dev server on this machine
 * (pnpm inngest), or Inngest Cloud in production.
 *
 * No signing key means dev mode, against the dev server. Inngest's own switch
 * is INNGEST_DEV; deciding from the key keeps src/lib/env.ts the one reader of
 * process.env, and lets the tests run in dev mode with no setup.
 */
export const inngest = new Inngest({
  id: "workbot",
  eventKey: INNGEST_EVENT_KEY,
  signingKey: INNGEST_SIGNING_KEY,
  isDev: !INNGEST_SIGNING_KEY,
});
