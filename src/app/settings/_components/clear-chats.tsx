"use client";

import { useSyncExternalStore } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import {
  clearConversations,
  getConversations,
  getServerConversations,
  subscribe,
} from "@/lib/conversations";
import { forgetAllConversations } from "@/lib/history-actions";

/**
 * Deletes every chat of the person: the server's copies, then this browser's.
 * It asks first, in a dialog, because it can't be undone. The button works
 * with none in this browser, since another one may have some. The owner is the
 * signed-in user, whose own list this is.
 */
export function ClearChats({ owner }: { owner?: string }) {
  const count = useSyncExternalStore(
    subscribe,
    () => getConversations(owner).length,
    () => getServerConversations().length,
  );

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card px-4 py-3">
      <p className="text-muted-foreground">
        {count === 0
          ? "No conversations are saved in this browser."
          : `${count} ${count === 1 ? "conversation is" : "conversations are"} saved in this browser.`}
      </p>
      <ConfirmButton
        action={async () => {
          await forgetAllConversations();
          clearConversations(owner);
        }}
        title="Clear all chats?"
        description="Every chat in this browser and every copy on the server will be deleted. This can't be undone."
        confirmLabel="Clear all chats"
        size="default"
      >
        Clear all chats
      </ConfirmButton>
    </div>
  );
}
