import { io } from "next/cache";

import { ConversationsView } from "@/app/chat/_components/conversations-view";
import { currentUser } from "@/lib/auth";
import { customer } from "@/lib/customer";
import { memoryOwner } from "@/lib/memory-owner";
import { replyUnderWay } from "@/lib/resumable";

/**
 * The conversation list and the open chat. io() comes before the new id, so
 * the build leaves this to request time instead of baking one id into the
 * page. Render it inside Suspense. The key starts a fresh chat when someone
 * signs in or out: Next.js keeps a visited page alive, with its open chat.
 */
export async function Conversations() {
  await io();
  const user = await currentUser();
  const person = await memoryOwner();
  const reply = person ? await replyUnderWay(person) : undefined;
  return (
    <ConversationsView
      key={user?.id ?? "public"}
      assistant={customer.assistant}
      newId={crypto.randomUUID()}
      underWay={reply?.conversation}
      owner={user?.id}
      numbers={customer.numbers}
    />
  );
}
