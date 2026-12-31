import { UI_MESSAGE_STREAM_HEADERS } from "ai";

import { DeleteRequest, Params } from "@/app/api/chat/[id]/stream/types";
import { personOf } from "@/lib/memory-owner";
import { followReply, replyUnderWay, stopReply } from "@/lib/resumable";

// A reader starts after the reply it follows, which has as long.
export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

const nothing = () => new Response(null, { status: 204 });

/** The reply under way, from its start to its end; 204 when there is none. */
export async function GET(request: Request, { params }: Context) {
  const parsed = Params.safeParse(await params);
  if (!parsed.success) {
    return Response.json({ issues: parsed.error.issues }, { status: 400 });
  }
  const person = await personOf(request.headers);
  const found = person && (await replyUnderWay(person, parsed.data.id));
  if (!found) return nothing();
  return new Response(
    followReply(found.reply).pipeThrough(new TextEncoderStream()),
    { headers: UI_MESSAGE_STREAM_HEADERS },
  );
}

/** Stops a reply: the model too, not only this page's connection. */
export async function DELETE(request: Request, { params }: Context) {
  const parsed = Params.extend(DeleteRequest.shape).safeParse({
    ...Object.fromEntries(new URL(request.url).searchParams),
    ...(await params),
  });
  if (!parsed.success) {
    return Response.json({ issues: parsed.error.issues }, { status: 400 });
  }
  const person = await personOf(request.headers);
  if (person) await stopReply(parsed.data.reply, parsed.data.id, person);
  return nothing();
}
