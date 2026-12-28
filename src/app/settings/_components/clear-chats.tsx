"use client";

import { useSyncExternalStore } from "react";

import { ConfirmButton } from "@/components/confirm-button";
import { Button } from "@/components/ui/button";
import {
  clearConversations,
  getConversations,
  getServerConversations,
  subscribe,
} from "@/lib/conversations";

/**
 * Conversations live only in this browser's localStorage, so clearing them
 * runs here, with no server call. It asks first, in a dialog, because it
 * can't be undone. The owner is the signed-in user, whose own list this is.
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
      {count === 0 ? (
        <Button variant="destructive" disabled>
          Clear all chats
        </Button>
      ) : (
        <ConfirmButton
          action={() => clearConversations(owner)}
          title="Clear all chats?"
          description={`All ${count} ${count === 1 ? "conversation" : "conversations"} in this browser will be deleted. This can't be undone.`}
          confirmLabel="Clear all chats"
          size="default"
        >
          Clear all chats
        </ConfirmButton>
      )}
    </div>
  );
}
