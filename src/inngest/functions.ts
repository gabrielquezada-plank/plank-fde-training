import type { InngestFunction } from "inngest";

import { channelReply } from "@/inngest/channel-reply";
import { deliverEvents } from "@/inngest/deliver-events";
import { documentApproval } from "@/inngest/document-approval";
import { reminders } from "@/inngest/reminders";
import { retention } from "@/inngest/retention";
import { reconcile, sync } from "@/inngest/sync";
import { watch } from "@/inngest/watch";

/**
 * Every function the app serves at /api/inngest. The engine learns this list
 * from the route, so a function missing here never runs.
 */
export const functions: InngestFunction.Any[] = [
  channelReply,
  deliverEvents,
  documentApproval,
  reminders,
  reconcile,
  retention,
  sync,
  watch,
];
