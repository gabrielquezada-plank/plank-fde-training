import type { UIMessage } from "ai";
import { z } from "zod";

/**
 * Conversations kept in the browser's localStorage. Pages read them through
 * useSyncExternalStore with subscribe, getConversations and
 * getServerConversations, and write them with saveConversations. Each user has
 * a list of their own beside the signed-out one, since an employee's chats can
 * hold internal documents and tickets: pass the user's id as the owner.
 */
export type Conversation = {
  id: string;
  title: string;
  messages: UIMessage[];
  updatedAt: number;
};

const KEY = "workbot.conversations";
const keyOf = (owner?: string) => (owner ? `${KEY}.${owner}` : KEY);
const TITLE_LENGTH = 60;

/** One stored conversation. Entries are checked one by one, so a bad one drops alone. */
const Stored = z.object({
  id: z.string(),
  title: z.string(),
  messages: z.array(
    z.custom<UIMessage>((m) => typeof m === "object" && m !== null),
  ),
  updatedAt: z.number(),
});

const NONE: Conversation[] = [];
const listeners = new Set<() => void>();

/**
 * The parsed list, cached by its key and the raw storage string. Unchanged data keeps the
 * same array, so useSyncExternalStore does not re-render.
 */
let cache: { key: string; raw: string | null; list: Conversation[] } = {
  key: KEY,
  raw: null,
  list: NONE,
};

/** Storage can be blocked, such as in some private windows: read nothing then. */
function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function getConversations(owner?: string): Conversation[] {
  const key = keyOf(owner);
  const raw = readStorage(key);
  if (key === cache.key && raw === cache.raw) return cache.list;
  let list = NONE;
  try {
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    if (Array.isArray(parsed)) {
      list = parsed.flatMap((entry) => {
        const result = Stored.safeParse(entry);
        return result.success ? [result.data] : [];
      });
    }
  } catch {
    // Unreadable data reads as no conversations.
  }
  cache = { key, raw, list };
  return list;
}

/**
 * The server has no localStorage. A constant empty list makes the server
 * render and the browser's first render agree; the stored list arrives after
 * hydration.
 */
export function getServerConversations(): Conversation[] {
  return NONE;
}

export function saveConversations(list: Conversation[], owner?: string) {
  try {
    localStorage.setItem(keyOf(owner), JSON.stringify(list));
  } catch {
    // Blocked or full storage: the conversation still works, unsaved.
    return;
  }
  for (const listener of listeners) listener();
}

/** Notifies on this tab's saves and on changes from other tabs. */
export function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith(KEY)) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The first question's text, cut to a short title. */
export function titleOf(messages: UIMessage[]): string {
  const first = messages.find((m) => m.role === "user");
  const text = (first?.parts ?? [])
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "New chat";
  return text.length > TITLE_LENGTH
    ? `${text.slice(0, TITLE_LENGTH - 1).trimEnd()}…`
    : text;
}

/**
 * Stores a conversation's messages and moves it to the front. A conversation
 * keeps the title from its first question.
 */
export function upsert(
  list: Conversation[],
  id: string,
  messages: UIMessage[],
  now = Date.now(),
): Conversation[] {
  const existing = list.find((c) => c.id === id);
  const title =
    existing && existing.title !== "New chat"
      ? existing.title
      : titleOf(messages);
  return [
    { id, title, messages, updatedAt: now },
    ...list.filter((c) => c.id !== id),
  ];
}

export function saveConversation(
  id: string,
  messages: UIMessage[],
  owner?: string,
) {
  saveConversations(upsert(getConversations(owner), id, messages), owner);
}

/** The list without one conversation. */
export function remove(list: Conversation[], id: string): Conversation[] {
  return list.filter((c) => c.id !== id);
}

/** Deletes one conversation from this browser. */
export function deleteConversation(id: string, owner?: string) {
  saveConversations(remove(getConversations(owner), id), owner);
}

/** Deletes every conversation the owner keeps in this browser. */
export function clearConversations(owner?: string) {
  saveConversations([], owner);
}
