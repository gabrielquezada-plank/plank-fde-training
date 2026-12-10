"use client";

import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import {
  clearConversations,
  getConversations,
  getServerConversations,
  subscribe,
} from "@/lib/conversations";

/**
 * Conversations live only in this browser's localStorage, so clearing them
 * runs here, with no server call. It asks first, because it can't be undone.
 */
export function ClearChats() {
  const count = useSyncExternalStore(
    subscribe,
    () => getConversations().length,
    () => getServerConversations().length,
  );

  const clear = () => {
    if (window.confirm(`Delete all ${count} conversations in this browser?`)) {
      clearConversations();
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm text-muted-foreground">
        {count === 0
          ? "No conversations are saved in this browser."
          : `${count} ${count === 1 ? "conversation is" : "conversations are"} saved in this browser.`}
      </p>
      <Button variant="outline" onClick={clear} disabled={count === 0}>
        Clear all chats
      </Button>
    </div>
  );
}
