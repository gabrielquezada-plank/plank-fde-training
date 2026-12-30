import { createHmac, timingSafeEqual } from "node:crypto";

import { z } from "zod";

import type { Address } from "@/lib/channel-model";
import { customer } from "@/lib/customer";
import {
  APP_URL,
  TWILIO_ACCOUNT_SID,
  TWILIO_API_URL,
  TWILIO_AUTH_TOKEN,
} from "@/lib/env";
import { redact } from "@/lib/redact";

/*
 * SMS and WhatsApp, through Twilio: checking its webhooks and sending
 * messages. Each is one form-encoded request, so it takes no SDK.
 */

/** The phone channels: the ones Twilio carries. */
export type Phone = { channel: "whatsapp" | "sms"; address: string };
export const isPhone = (from: Address): from is Phone =>
  from.channel !== "slack";

/**
 * Twilio's signature of a request: the HMAC-SHA1, under the auth token, of the
 * URL it calls and each parameter, name then value, sorted by name.
 */
export function signatureOf(
  url: string,
  params: URLSearchParams,
  token: string,
): string {
  const names = [...new Set(params.keys())].sort();
  const signed = names.map((name) =>
    // A repeated name counts once for each different value, as in the SDK.
    [...new Set(params.getAll(name))]
      .sort()
      .map((value) => name + value)
      .join(""),
  );
  return createHmac("sha1", token)
    .update(url + signed.join(""))
    .digest("base64");
}

/** Whether Twilio signed the request. */
export function signedByTwilio(
  url: string,
  params: URLSearchParams,
  header: string | null,
  token: string,
): boolean {
  if (!header) return false;
  const expected = Buffer.from(signatureOf(url, params, token), "base64");
  const given = Buffer.from(header, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * The parameters of a webhook that Twilio signed, or the response that
 * refuses it. Nothing else may read the request first. The URL is APP_URL's
 * and not the request's, which a proxy in front of the app can change.
 */
export async function fromTwilio(
  request: Request,
): Promise<URLSearchParams | Response> {
  if (!TWILIO_AUTH_TOKEN || !APP_URL) {
    return Response.json(
      { error: "The Twilio webhook isn't set up." },
      { status: 503 },
    );
  }
  const { pathname, search } = new URL(request.url);
  const params = new URLSearchParams(await request.text());
  const header = request.headers.get("x-twilio-signature");
  return signedByTwilio(
    APP_URL + pathname + search,
    params,
    header,
    TWILIO_AUTH_TOKEN,
  )
    ? params
    : Response.json({ error: "The signature doesn't match." }, { status: 401 });
}

/** An address as Twilio writes it: whatsapp:+1555… or +1555…. */
export const written = ({ channel, address }: Phone) =>
  channel === "whatsapp" ? `whatsapp:${address}` : address;

/** The phone behind Twilio's From; undefined for a short code or a name. */
export function phoneOf(from: string): Phone | undefined {
  const [, whatsapp, address] =
    /^(whatsapp:)?(\+[1-9]\d{6,14})$/.exec(from) ?? [];
  return address
    ? { channel: whatsapp ? "whatsapp" : "sms", address }
    : undefined;
}

/** What came of a send. Only `later` is worth another try. */
export type Sent =
  | { outcome: "accepted"; sid: string }
  | { outcome: "later" | "refused"; reason: string };

const Refusal = z.object({ code: z.number(), message: z.string() });

/**
 * Hands one message to Twilio: text, or a template WhatsApp approved. Twilio
 * reports on it to /api/webhooks/twilio/status with our id, so a report finds
 * its row even before Twilio's own id is stored.
 */
export async function sendMessage(
  id: string,
  to: Phone,
  content: { text: string } | { template: string },
): Promise<Sent> {
  const from = customer.numbers[to.channel];
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !APP_URL || !from) {
    return {
      outcome: "refused",
      reason: "no Twilio account is configured",
    };
  }
  let response: Response;
  try {
    response = await fetch(
      `${TWILIO_API_URL}/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`,
      {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64")}`,
        },
        body: new URLSearchParams({
          To: written(to),
          From: written({ ...to, address: from }),
          ...("text" in content
            ? { Body: content.text }
            : { ContentSid: content.template }),
          StatusCallback: `${APP_URL}/api/webhooks/twilio/status?id=${id}`,
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
  } catch (error) {
    return {
      outcome: "later",
      reason: `Twilio didn't answer: ${redact((error as Error).message)}`,
    };
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (response.ok) {
    const sid = z.object({ sid: z.string().min(1) }).safeParse(body).data?.sid;
    // Taken, most likely, so it isn't sent again.
    return sid
      ? { outcome: "accepted", sid }
      : { outcome: "refused", reason: "Twilio's answer had no message id" };
  }
  const refusal = Refusal.safeParse(body).data;
  return {
    outcome:
      response.status === 429 || response.status >= 500 ? "later" : "refused",
    reason: refusal
      ? `Twilio ${refusal.code}: ${redact(refusal.message)}`
      : `Twilio answered ${response.status}`,
  };
}
