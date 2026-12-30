import { AsyncLocalStorage } from "node:async_hooks";

import type { UIMessage } from "ai";

import type { Channel } from "@/lib/channel-model";
import type { Role } from "@/lib/roles";

/** The conversation a turn belongs to, for a tool that hands it to a person. */
export type Conversation = {
  id: string;
  /** Whose it is: a person, or a thread that several share. */
  owner: string;
  channel: Channel;
  /** Where a person can reply; nowhere for a visitor who isn't signed in. */
  replyTo?: string;
  /** The address they write from, to count their hand-offs. */
  from?: string;
  messages: UIMessage[];
};

/**
 * Who the running code works for. It is set once at the top of a request or
 * a command and followed through everything awaited, so a trace knows whom to
 * charge and a tool knows what its caller may do.
 */
export type TraceContext = {
  /** Whom the cost is charged to: a user, a visitor's id, api, workflow… */
  caller: string;
  /** What the call does: chat, intake, extract… */
  name: string;
  /** The prompt and its version, such as workbot/system@1. */
  prompt?: string;
  /** The caller's role, read by every tool. Without one, it's the public. */
  role?: Role;
  /** The signed-in user, whose own token a call to a provider uses. */
  userId?: string;
  /** The conversation, in a chat; no trace stores it. */
  conversation?: Conversation;
};

const store = new AsyncLocalStorage<TraceContext>();

/** Outside any withTrace, such as in a script: charged to nobody in particular. */
const UNTRACED: TraceContext = { caller: "unknown", name: "call" };

/**
 * Runs fn with a trace context that every model call and tool inside reads,
 * through everything it awaits. A nested withTrace keeps what it doesn't set,
 * so a route can name a call without repeating its caller.
 */
export function withTrace<T>(context: Partial<TraceContext>, fn: () => T): T {
  return store.run({ ...currentTrace(), ...context }, fn);
}

/** The trace context of the code running now. */
export function currentTrace(): TraceContext {
  return store.getStore() ?? UNTRACED;
}

/**
 * Runs a command as the operator: whoever has a terminal here has the
 * database too, so its tools get the admin role. Never call it from the app.
 */
export function asOperator<T>(fn: () => T): T {
  return withTrace({ caller: "terminal", role: "admin" }, fn);
}
