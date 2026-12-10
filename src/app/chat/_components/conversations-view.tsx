"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import type { UIMessage } from "ai";
import { Trash2Icon } from "lucide-react";

import { Chat } from "@/components/chat/chat";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import {
  deleteConversation,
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
  // Deleting the open conversation starts a new one in its place.
  const remove = (id: string) => {
    deleteConversation(id);
    if (id === activeId) newChat();
  };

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
              <li
                key={c.id}
                className={cn(
                  "group flex items-center rounded-md hover:bg-muted",
                  c.id === activeId && "bg-muted",
                )}
              >
                <button
                  type="button"
                  onClick={() => setActiveId(c.id)}
                  aria-current={c.id === activeId ? "page" : undefined}
                  className={cn(
                    "min-w-0 flex-1 truncate px-3 py-2 text-left text-sm",
                    c.id === activeId && "font-medium",
                  )}
                >
                  {c.title}
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => remove(c.id)}
                  aria-label={`Delete conversation: ${c.title}`}
                  title="Delete conversation"
                  className="mr-1 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <Trash2Icon />
                </Button>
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
        {active && (
          <Button
            variant="outline"
            onClick={() => remove(activeId)}
            aria-label={`Delete conversation: ${active.title}`}
          >
            <Trash2Icon />
          </Button>
        )}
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
