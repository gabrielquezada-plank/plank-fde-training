import { StatusRequest } from "@/app/api/webhooks/twilio/types";
import { recordStatus } from "@/lib/outbound";
import { fromTwilio } from "@/lib/twilio";

/** Twilio's word on a message WorkBot sent, named by our id in the address. */
export async function POST(request: Request) {
  const params = await fromTwilio(request);
  if (params instanceof Response) return params;
  const report = StatusRequest.safeParse({
    ...Object.fromEntries(params),
    id: new URL(request.url).searchParams.get("id"),
  });
  if (!report.success) {
    return Response.json({ error: "That isn't a report." }, { status: 400 });
  }
  const { id, MessageSid, MessageStatus, ErrorCode } = report.data;
  await recordStatus(id, MessageSid, MessageStatus, ErrorCode);
  return new Response(null, { status: 204 });
}
