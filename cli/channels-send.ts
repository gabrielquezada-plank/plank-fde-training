// pnpm channels:send: a message to WorkBot on this machine as Twilio would
// send it, signed with TWILIO_AUTH_TOKEN, to try SMS and WhatsApp without an
// account. The answer runs on the Anthropic API and costs money.

import { randomBytes } from "node:crypto";

import { customer } from "@/lib/customer";
import { APP_URL, TWILIO_AUTH_TOKEN } from "@/lib/env";
import { signatureOf, written } from "@/lib/twilio";

const USAGE = `Usage:
  pnpm channels:send whatsapp|sms <number> "<message>"

Such as: pnpm channels:send whatsapp +15105550142 "Do you deliver?"
The number is a made-up one: +1, an area code, then 555-0100 to 555-0199.
It needs pnpm dev and pnpm inngest running, and in .env.local:
  APP_URL            this machine, such as http://localhost:3000
  TWILIO_AUTH_TOKEN  any made-up value: openssl rand -hex 16`;

async function main() {
  const [channel, address, text, ...rest] = process.argv.slice(2);
  if (
    (channel !== "whatsapp" && channel !== "sms") ||
    !/^\+1\d{3}55501\d\d$/.test(address ?? "") ||
    !text ||
    rest.length > 0
  ) {
    throw new Error(USAGE);
  }
  if (!APP_URL || !TWILIO_AUTH_TOKEN) {
    throw new Error(`APP_URL or TWILIO_AUTH_TOKEN isn't set.\n\n${USAGE}`);
  }
  if (!["localhost", "127.0.0.1"].includes(new URL(APP_URL).hostname)) {
    throw new Error("APP_URL isn't this machine, so nothing was sent.");
  }
  const url = `${APP_URL}/api/webhooks/twilio`;
  const body = new URLSearchParams({
    MessageSid: `SM${randomBytes(16).toString("hex")}`,
    From: written({ channel, address }),
    To: written({ channel, address: customer.numbers[channel] ?? "" }),
    Body: text,
    NumMedia: "0",
  });
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "x-twilio-signature": signatureOf(url, body, TWILIO_AUTH_TOKEN),
    },
    body,
  });
  if (!response.ok) {
    throw new Error(
      `WorkBot answered ${response.status}: ${await response.text()}`,
    );
  }
  console.log(
    `WorkBot took it. The reply will be in ${APP_URL}/admin/channels.`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
