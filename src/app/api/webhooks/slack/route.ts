import { after } from "next/server";

import { receiveSlack } from "@/lib/bot";

/** Slack hears back at once; the turns after it have this many seconds. */
export const maxDuration = 300;

/** Slack's events: its check of the address, and the messages. */
export const POST = (request: Request) =>
  receiveSlack(request, (task) => after(() => task));
