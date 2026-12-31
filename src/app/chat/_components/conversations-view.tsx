"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import type { UIMessage } from "ai";
import { Trash2Icon } from "lucide-react";

import { Chat } from "@/components/chat/chat";
import { ConfirmButton } from "@/components/confirm-button";
import { LinkCode } from "@/components/link-code";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { makePhoneCode } from "@/lib/channel-actions";
import type { Numbers } from "@/lib/channel-model";
import {
  deleteConversation,
  getConversations,
  getServerConversations,
  saveConversation,
  subscribe,
} from "@/lib/conversations";
import { forgetConversation } from "@/lib/history-actions";
import { cn } from "cn";

/**
 * The stored conversations beside the open chat: a sidebar on wide screens,
 * a select and a New chat button on a phone.
 */
export function ConversationsView({
  assistant,
  newId,
  underWay,
  owner,
  numbers = {},
}: {
  /** The assistant's name, from the customer's file. */
  assistant: string;
  newId: string;
  /** The conversation whose reply is still being written, to go back to. */
  underWay?: string;
  /** The signed-in user's id, whose own list this is. */
  owner?: string;
  /** The assistant's phone numbers, for the links that open an app. */
  numbers?: Numbers;
}) {
  const conversations = useSyncExternalStore(
    subscribe,
    () => getConversations(owner),
    getServerConversations,
  );
  const [chosen, setActiveId] = useState<string>();
  // Only one this browser started: it may be another device's.
  const resumes = conversations.some((c) => c.id === underWay);
  const activeId = chosen ?? (underWay && resumes ? underWay : newId);
  const active = conversations.find((c) => c.id === activeId);

  // A chat deleted during a reply still reports its messages as it closes.
  const deleted = useRef(new Set<string>());
  const onMessages = useCallback(
    (messages: UIMessage[]) => {
      if (deleted.current.has(activeId)) return;
      saveConversation(activeId, messages, owner);
    },
    [activeId, owner],
  );
  const newChat = () => setActiveId(crypto.randomUUID());
  // The server's copy goes first: if that fails, the dialog says so and the
  // chat stays. Deleting the open conversation starts a new one in its place.
  const remove = async (id: string) => {
    await forgetConversation(id);
    deleted.current.add(id);
    deleteConversation(id, owner);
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
                <ConfirmButton
                  action={() => remove(c.id)}
                  title="Delete this conversation?"
                  description={`“${c.title}” will be deleted. This can't be undone.`}
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete conversation: ${c.title}`}
                  className="mr-1 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100"
                >
                  <Trash2Icon />
                </ConfirmButton>
              </li>
            ))}
          </ul>
          {conversations.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              No saved chats yet.
            </p>
          )}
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
          <ConfirmButton
            action={() => remove(activeId)}
            title="Delete this conversation?"
            description={`“${active.title}” will be deleted. This can't be undone.`}
            size="icon"
            aria-label={`Delete conversation: ${active.title}`}
          >
            <Trash2Icon />
          </ConfirmButton>
        )}
        <Button onClick={newChat}>New chat</Button>
      </div>

      {/* The key remounts useChat, so one hook never holds two conversations. */}
      <div
        key={activeId}
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-3"
      >
        <Chat
          assistant={assistant}
          id={activeId}
          initialMessages={active?.messages}
          onMessages={onMessages}
          resume
          className="min-h-0 flex-1 rounded-lg border"
        />
        {active && (
          <LinkCode
            label="Continue on your phone"
            make={() => makePhoneCode(activeId)}
            numbers={numbers}
          >
            {numbers.whatsapp || numbers.sms
              ? `Send this to ${assistant} from your phone, and this chat goes on there. An administrator can then read it whole.`
              : `${assistant} has no phone number yet, so there is nowhere to send this for now.`}
          </LinkCode>
        )}
      </div>
    </div>
  );
}
