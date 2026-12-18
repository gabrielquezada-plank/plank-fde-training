import type { UIMessage } from "ai";
import { z } from "zod";

/**
 * Conversations kept in the browser's localStorage. Pages read them through
 * useSyncExternalStore with subscribe, getConversations and
 * getServerConversations, and write them with saveConversations.
 */
export type Conversation = {
  id: string;
  title: string;
  messages: UIMessage[];
  updatedAt: number;
};

const KEY = "workbot.conversations";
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
 * The parsed list, cached by the raw storage string. Unchanged data keeps the
 * same array, so useSyncExternalStore does not re-render.
 */
let cache: { raw: string | null; list: Conversation[] } = {
  raw: null,
  list: NONE,
};

/** Storage can be blocked, such as in some private windows: read nothing then. */
function readStorage(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function getConversations(): Conversation[] {
  const raw = readStorage();
  if (raw === cache.raw) return cache.list;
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
  cache = { raw, list };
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

export function saveConversations(list: Conversation[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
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
    if (event.key === KEY) listener();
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

export function saveConversation(id: string, messages: UIMessage[]) {
  saveConversations(upsert(getConversations(), id, messages));
}

/** The list without one conversation. */
export function remove(list: Conversation[], id: string): Conversation[] {
  return list.filter((c) => c.id !== id);
}

/** Deletes one conversation from this browser. */
export function deleteConversation(id: string) {
  saveConversations(remove(getConversations(), id));
}

/** Deletes every conversation kept in this browser. */
export function clearConversations() {
  saveConversations([]);
}
