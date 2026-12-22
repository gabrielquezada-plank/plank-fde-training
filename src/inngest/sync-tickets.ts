import { cron } from "inngest";

import { inngest } from "@/inngest/client";
import { ticketsSyncRequested } from "@/inngest/events";
import { GITHUB_REPO } from "@/lib/env";
import { githubConnect, githubEnabled } from "@/lib/github";
import { withMcp } from "@/lib/mcp";
import { pullTickets } from "@/lib/tickets";

/**
 * Copies what changed in the tickets since the last pull, every 15 minutes
 * and on demand. The pull is one step, which Inngest retries; a token that
 * stays expired leaves the copy stale, and searches go on reading it.
 * Without a token and a repository, it does nothing.
 */
export const syncTickets = inngest.createFunction(
  {
    id: "sync-tickets",
    triggers: [cron("*/15 * * * *"), ticketsSyncRequested],
  },
  async ({ step }) => {
    if (!githubEnabled() || !GITHUB_REPO) return { skipped: true };
    const repository = GITHUB_REPO;
    return step.run("pull", () =>
      withMcp(
        () => githubConnect({ readOnly: true }),
        (mcp) => pullTickets(mcp, repository),
      ),
    );
  },
);
