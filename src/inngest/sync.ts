import { cron } from "inngest";

import { inngest } from "@/inngest/client";
import {
  ticketsReconcileRequested,
  ticketsSyncRequested,
} from "@/inngest/events";
import { keepLetter } from "@/lib/dead-letters";
import { everyDocument } from "@/lib/documents";
import { GITHUB_REPO } from "@/lib/env";
import { githubConnect, githubEnabled } from "@/lib/github";
import { withMcp } from "@/lib/mcp";
import { everyRequest } from "@/lib/requests";
import { pullTickets } from "@/lib/tickets";
import {
  fromDocument,
  fromRequest,
  upsertContact,
  upsertTicket,
} from "@/lib/unified";

/** The pull, read-only, or null without a token and a repository. */
function pull(full: boolean) {
  if (!githubEnabled() || !GITHUB_REPO) return null;
  const repository = GITHUB_REPO;
  return withMcp(
    () => githubConnect({ readOnly: true }),
    (mcp) => pullTickets(mcp, repository, { full }),
  );
}

/**
 * Keeps the copy fresh every 15 minutes and on demand, in 3 steps that
 * Inngest retries one by one: pull the issues changed since the newest
 * stored change, then map every request into the tickets and every
 * document's sender into the contacts. Requests and documents are WorkBot's
 * own rows, so they are mapped whole each time. A token that stays expired
 * fails the pull, and searches go on reading the copy.
 */
export const sync = inngest.createFunction(
  {
    id: "sync",
    concurrency: 1,
    onFailure: (failure) => keepLetter("sync", failure),
    triggers: [cron("*/15 * * * *"), ticketsSyncRequested],
  },
  async ({ step }) => {
    const pulled = await step.run("pull", () => pull(false));
    const requests = await step.run("requests", async () => {
      const all = await everyRequest();
      for (const request of all) await upsertTicket(fromRequest(request));
      return all.length;
    });
    const contacts = await step.run("contacts", async () => {
      let count = 0;
      for (const document of await everyDocument()) {
        const contact = fromDocument(document);
        if (contact) {
          await upsertContact(contact);
          count++;
        }
      }
      return count;
    });
    return { pulled, requests, contacts };
  },
);

/**
 * Each night, and on demand, pulls every issue, open and closed, to catch
 * what the pull and the webhook missed: changes the copy never got, and
 * issues deleted at the vendor, whose rows it drops.
 */
export const reconcile = inngest.createFunction(
  {
    id: "reconcile",
    concurrency: 1,
    onFailure: (failure) => keepLetter("reconcile", failure),
    triggers: [cron("0 3 * * *"), ticketsReconcileRequested],
  },
  async ({ step }) => step.run("reconcile", () => pull(true)),
);
