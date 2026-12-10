"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import type { UIMessage } from "ai";

import { Chat } from "@/components/chat/chat";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import {
  getConversations,
  getServerConversations,
  saveConversation,
  subscribe,
} from "@/lib/conversations";
import { cn } from "cn";

/**
 * The stored conversations beside the open chat: a sidebar on wide screens,
 * a select and a New chat button on a phone.
 */
export function ConversationsView({ newId }: { newId: string }) {
  const conversations = useSyncExternalStore(
    subscribe,
    getConversations,
    getServerConversations,
  );
  const [activeId, setActiveId] = useState(newId);
  const active = conversations.find((c) => c.id === activeId);

  const onMessages = useCallback(
    (messages: UIMessage[]) => saveConversation(activeId, messages),
    [activeId],
  );
  const newChat = () => setActiveId(crypto.randomUUID());

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 md:flex-row">
      <aside className="hidden w-60 shrink-0 flex-col gap-3 md:flex">
        <Button onClick={newChat}>New chat</Button>
        <nav
          aria-label="Conversations"
          className="min-h-0 flex-1 overflow-y-auto"
        >
          <ul className="flex flex-col gap-1">
            {conversations.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setActiveId(c.id)}
                  aria-current={c.id === activeId ? "page" : undefined}
                  className={cn(
                    "w-full truncate rounded-md px-3 py-2 text-left text-sm hover:bg-muted",
                    c.id === activeId && "bg-muted font-medium",
                  )}
                >
                  {c.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="flex gap-2 md:hidden">
        <NativeSelect
          aria-label="Conversation"
          value={active ? activeId : ""}
          onChange={(event) => setActiveId(event.target.value)}
          className="min-w-0 flex-1"
        >
          <option value="" disabled>
            New chat
          </option>
          {conversations.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </NativeSelect>
        <Button onClick={newChat}>New chat</Button>
      </div>

      {/* The key remounts useChat, so one hook never holds two conversations. */}
      <Chat
        key={activeId}
        id={activeId}
        initialMessages={active?.messages}
        onMessages={onMessages}
        className="min-h-0 flex-1 rounded-lg border"
      />
    </div>
  );
}
