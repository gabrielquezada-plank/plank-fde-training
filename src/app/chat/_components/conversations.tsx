import { io } from "next/cache";

import { ConversationsView } from "@/app/chat/_components/conversations-view";

/**
 * The conversation list and the open chat. io() comes before the new id, so
 * the build leaves this to request time instead of baking one id into the
 * page. Render it inside Suspense.
 */
export async function Conversations() {
  await io();
  return <ConversationsView newId={crypto.randomUUID()} />;
}
