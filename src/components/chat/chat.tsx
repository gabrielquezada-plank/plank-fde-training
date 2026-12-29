"use client";

import { useChat } from "@ai-sdk/react";
import {
  GetResponse,
  MAX_MESSAGE_LENGTH,
  MODEL_UNREACHABLE,
} from "@/app/api/chat/types";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { Message } from "@/components/chat/message";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { unsaved } from "@/lib/channel-model";
import { cn } from "cn";

/** How close to the bottom, in pixels, still counts as at the bottom. */
const FOLLOW_MARGIN = 48;

export function isAtBottom(el: {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}) {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_MARGIN;
}

/** Enter sends; Shift+Enter, or Enter while composing text, adds a line. */
export function sendsOnEnter(event: {
  key: string;
  shiftKey: boolean;
  isComposing?: boolean;
}) {
  return event.key === "Enter" && !event.shiftKey && !event.isComposing;
}

const transport = new DefaultChatTransport({ api: "/api/chat" });

/**
 * A conversation with WorkBot over /api/chat. The list follows the stream
 * while the reader is at the bottom, and stops following when they scroll up.
 */
export function Chat({
  assistant,
  id,
  initialMessages,
  onMessages,
  className,
}: {
  /** The assistant's name, from the customer's file, passed by the server. */
  assistant: string;
  id?: string;
  initialMessages?: UIMessage[];
  /** Called with the whole conversation each time a reply finishes. */
  onMessages?: (messages: UIMessage[]) => void;
  className?: string;
}) {
  const {
    messages,
    setMessages,
    sendMessage,
    regenerate,
    status,
    stop,
    error,
  } = useChat({ id, messages: initialMessages, transport });
  // The server's copy, from when the conversation was opened.
  const [copy, setCopy] = useState<UIMessage[]>();
  const [input, setInput] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastStatus = useRef(status);
  const latest = useRef({ messages, onMessages, saved: messages.length });

  // Fires when the status returns to ready, so the page saves once per
  // reply, not once per token.
  useEffect(() => {
    latest.current.messages = messages;
    latest.current.onMessages = onMessages;
    const finished = status === "ready" && lastStatus.current !== "ready";
    lastStatus.current = status;
    if (finished && messages.length > 0) {
      latest.current.saved = messages.length;
      onMessages?.(messages);
    }
  }, [status, messages, onMessages]);

  // Leaving mid-reply, such as switching conversations, unmounts the chat
  // before it is ready again: save what it has so the question is not lost.
  useEffect(() => {
    const state = latest.current;
    return () => {
      if (state.messages.length > state.saved) {
        state.saved = state.messages.length;
        state.onMessages?.(state.messages);
      }
    };
  }, []);

  // Opening a conversation asks for the server's copy, which may have turns
  // from another channel. Without an answer, this browser's copy stays.
  useEffect(() => {
    if (!id || latest.current.messages.length === 0) return;
    const request = new AbortController();
    fetch(`/api/chat?id=${encodeURIComponent(id)}`, { signal: request.signal })
      .then(async (response) => {
        if (response.ok) {
          setCopy(GetResponse.parse(await response.json()).messages);
        }
      })
      .catch(() => {});
    return () => request.abort();
  }, [id]);

  // Shown between replies, so it never replaces one that is streaming. Doing
  // it again changes nothing: what came after the copy stays after it.
  useEffect(() => {
    if (!copy || status !== "ready") return;
    setMessages((shown) => [...copy, ...unsaved(copy, shown)]);
  }, [copy, status, setMessages]);

  useEffect(() => {
    const el = list.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [messages, status]);

  const busy = status === "submitted" || status === "streaming";

  function send() {
    const text = input.trim();
    if (!text || busy) return;
    following.current = true;
    sendMessage({ text });
    setInput("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      sendsOnEnter({ ...event, isComposing: event.nativeEvent.isComposing })
    ) {
      event.preventDefault();
      send();
    }
  }

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div
        ref={list}
        onScroll={(event) => {
          following.current = isAtBottom(event.currentTarget);
        }}
        className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4"
        aria-live="polite"
      >
        {messages.length === 0 && (
          <p className="text-center text-sm text-muted-foreground">
            Ask about a company policy, or for a calculation.
          </p>
        )}
        {messages.map((message) => (
          <Message key={message.id} message={message} />
        ))}
        {status === "submitted" && (
          <span
            className="inline-block size-2.5 animate-pulse rounded-full bg-muted-foreground"
            aria-label={`${assistant} is thinking`}
          />
        )}
        {error && (
          <div className="flex items-center gap-3">
            <p role="alert" className="text-sm text-destructive">
              {error.message.includes("Too many requests")
                ? "You've reached this hour's limit of messages. Try again later."
                : error.message === MODEL_UNREACHABLE
                  ? MODEL_UNREACHABLE
                  : "Something went wrong. Try again."}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                following.current = true;
                regenerate();
              }}
            >
              Retry
            </Button>
          </div>
        )}
      </div>
      <form
        className="flex items-end gap-2 border-t p-3"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <Textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={`Message ${assistant}`}
          maxLength={MAX_MESSAGE_LENGTH}
          aria-label="Message"
          rows={1}
          className="max-h-48 min-h-10 resize-none"
        />
        {status === "streaming" ? (
          <Button type="button" variant="outline" onClick={() => stop()}>
            Stop
          </Button>
        ) : (
          <Button type="submit" disabled={busy || !input.trim()}>
            Send
          </Button>
        )}
      </form>
    </div>
  );
}
