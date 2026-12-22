"use server";

import { refresh } from "next/cache";

import { GITHUB_REPO } from "@/lib/env";
import { githubConnect, githubEnabled } from "@/lib/github";
import { withMcp } from "@/lib/mcp";
import { pullTickets } from "@/lib/tickets";

/** What Sync now returns for its form: what came, or an error. */
export type SyncState = { error?: string; count?: number };

/**
 * Pulls what changed since the last pull, as the 15-minute schedule does,
 * and refreshes the page. Its calls go to GitHub's server, not a model.
 */
export async function syncNow(): Promise<SyncState> {
  if (!githubEnabled() || !GITHUB_REPO) {
    return { error: "Set GITHUB_TOKEN and GITHUB_REPO to sync the tickets." };
  }
  const repository = GITHUB_REPO;
  try {
    const { count } = await withMcp(
      () => githubConnect({ readOnly: true }),
      (mcp) => pullTickets(mcp, repository),
    );
    refresh();
    return { count };
  } catch (error) {
    console.error("syncNow:", error);
    return {
      error:
        "The sync failed: GitHub refused the token or didn't answer. The copy below is the last one.",
    };
  }
}
