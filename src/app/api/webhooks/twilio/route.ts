import { PostRequest } from "@/app/api/webhooks/twilio/types";
import { inngest } from "@/inngest/client";
import { messageReceived } from "@/inngest/events";
import { senderOf } from "@/lib/channels";
import { keepInbound } from "@/lib/inbound";
import { fromTwilio, phoneOf } from "@/lib/twilio";

/** TwiML, Twilio's reply format, that says nothing: the reply comes later. */
const nothing = () =>
  new Response("<Response/>", { headers: { "content-type": "text/xml" } });

/**
 * A message from a phone. It is kept and handed to the workflow under
 * Twilio's id, so a redelivery starts nothing new. An error here answers 500,
 * and Twilio tries again if the webhook's address asks it to (docs/config.md).
 */
export async function POST(request: Request) {
  const params = await fromTwilio(request);
  if (params instanceof Response) return params;
  const message = PostRequest.safeParse(Object.fromEntries(params));
  if (!message.success) {
    return Response.json({ error: "That isn't a message." }, { status: 400 });
  }
  const { MessageSid: id, From, Body: text } = message.data;
  const from = phoneOf(From);
  // A short code or a company's name can't be answered.
  if (!from) return nothing();
  await keepInbound({ id, ...from, text });
  const { id: sender } = await senderOf(from);
  await inngest.send(messageReceived.create({ id, sender }, { id }));
  return nothing();
}
