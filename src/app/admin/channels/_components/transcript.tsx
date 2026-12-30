import { notFound } from "next/navigation";

import { Message } from "@/components/chat/message";
import { requireUser } from "@/lib/auth";
import { whoIs } from "@/lib/channel-model";
import { readChannelConversation } from "@/lib/history";

/** The id in a page's address, which Next.js leaves encoded. */
function decoded(id: string): string | undefined {
  try {
    return decodeURIComponent(id);
  } catch {
    return undefined;
  }
}

/** One conversation, whole. Only admins: it is someone else's. */
export async function Transcript({ id }: { id: string }) {
  await requireUser("admin");
  const key = decoded(id);
  const conversation = key && (await readChannelConversation(key));
  if (!conversation) notFound();
  const { person, name, messages } = conversation;
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">
        {whoIs(person, name)}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        A conversation of {messages.length} messages. One with no label was
        written on the web. Open a tool call to see what it was asked and what
        it gave back.
      </p>
      <div className="mt-6 space-y-6 rounded-xl border p-4">
        {messages.map((message) => (
          <Message key={message.id} message={message} />
        ))}
      </div>
    </>
  );
}
