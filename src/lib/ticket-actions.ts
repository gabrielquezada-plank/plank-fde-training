"use server";

import { refresh } from "next/cache";

import { logError } from "@/lib/redact";
import { GITHUB_REPO } from "@/lib/env";
import { githubConnect, githubEnabled } from "@/lib/github";
import { withMcp } from "@/lib/mcp";
import { pullTickets } from "@/lib/tickets";
import { requireUser } from "@/lib/auth";

/** What Sync now and Reconcile now return for their forms. */
export type SyncState = {
  error?: string;
  count?: number;
  missed?: number;
  gone?: number;
};

/** Runs a pull, read-only, and refreshes the page; its calls go to GitHub. */
async function run(full: boolean): Promise<SyncState> {
  if (!githubEnabled() || !GITHUB_REPO) {
    return { error: "Set GITHUB_TOKEN and GITHUB_REPO to sync the tickets." };
  }
  const repository = GITHUB_REPO;
  try {
    const { count, missed, gone } = await withMcp(
      () => githubConnect({ readOnly: true }),
      (mcp) => pullTickets(mcp, repository, { full }),
    );
    refresh();
    return full ? { count, missed, gone } : { count };
  } catch (error) {
    logError(full ? "reconcileNow:" : "syncNow:", error);
    return {
      error:
        "The sync failed: GitHub refused the token or didn't answer. The copy below is the last one.",
    };
  }
}

/** Pulls what changed since the last pull, as the 15-minute schedule does. */
export async function syncNow(): Promise<SyncState> {
  await requireUser("agent");
  return run(false);
}

/**
 * Pulls every issue, as the nightly reconciliation does: it fixes what the
 * other paths missed and drops what GitHub deleted.
 */
export async function reconcileNow(): Promise<SyncState> {
  await requireUser("agent");
  return run(true);
}
