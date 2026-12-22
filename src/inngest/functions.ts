import type { InngestFunction } from "inngest";

import { documentApproval } from "@/inngest/document-approval";
import { reminders } from "@/inngest/reminders";
import { syncTickets } from "@/inngest/sync-tickets";
import { watch } from "@/inngest/watch";

/**
 * Every function the app serves at /api/inngest. The engine learns this list
 * from the route, so a function missing here never runs.
 */
export const functions: InngestFunction.Any[] = [
  documentApproval,
  reminders,
  syncTickets,
  watch,
];
