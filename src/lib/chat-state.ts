import { randomUUID } from "node:crypto";

import type { Lock, StateAdapter } from "chat";

import { settings } from "@/lib/customer";
import { query } from "@/lib/db";

/*
 * What the Chat SDK keeps between requests, in one table of WorkBot's own
 * (chat_state), so the tenant's policy covers it too. Each operation is one
 * statement, so 2 servers can't both win. A row past its time counts as
 * absent, and the retention job deletes it.
 */

const DAY = 24 * 60 * 60 * 1000;

/** The time a row ends, from the parameter with its milliseconds; null never. */
const until = (param: string) =>
  `now() + ${param}::float8 * interval '1 millisecond'`;
const LIVE = "(chat_state.expires_at is null or chat_state.expires_at > now())";

async function put(key: string, value: unknown, ttlMs?: number) {
  await query(
    `insert into chat_state (key, value, expires_at)
     values ($1, $2::text::jsonb, ${until("$3")})
     on conflict (tenant, key) do update set
       value = excluded.value, expires_at = excluded.expires_at`,
    [key, JSON.stringify(value), ttlMs ?? null],
  );
}

/** Whether it was set: only when there was no live value. */
async function putNew(key: string, value: unknown, ttlMs?: number) {
  const rows = await query(
    `insert into chat_state (key, value, expires_at)
     values ($1, $2::text::jsonb, ${until("$3")})
     on conflict (tenant, key) do update set
       value = excluded.value, expires_at = excluded.expires_at
       where not ${LIVE}
     returning 1`,
    [key, JSON.stringify(value), ttlMs ?? null],
  );
  return rows.length > 0;
}

async function read<T>(key: string): Promise<T | null> {
  const [row] = await query<{ value: T }>(
    `select value from chat_state where key = $1 and ${LIVE}`,
    [key],
  );
  return row?.value ?? null;
}

const remove = (key: string) =>
  query("delete from chat_state where key = $1", [key]);

/** Adds to the end of a list, keeps the newest `max`, and returns its length. */
async function push(
  key: string,
  value: unknown,
  ttlMs?: number,
  max = 1_000_000,
): Promise<number> {
  const [row] = await query<{ length: number }>(
    `insert into chat_state (key, value, expires_at)
     values ($1, jsonb_build_array($2::text::jsonb), ${until("$3")})
     on conflict (tenant, key) do update set
       value = jsonb_path_query_array(
         case when ${LIVE} then chat_state.value else '[]' end || excluded.value,
         '$[last - $n to last]', jsonb_build_object('n', $4::int - 1)),
       expires_at = excluded.expires_at
     returning jsonb_array_length(value) as length`,
    [key, JSON.stringify(value), ttlMs ?? null, max],
  );
  return row.length;
}

/** The queue, lock and values of one thread never share a key. */
const lockKey = (thread: string) => `lock:${thread}`;
const queueKey = (thread: string) => `queue:${thread}`;
const threadKey = (thread: string) => `thread:${thread}`;
const valueKey = (key: string) => `value:${key}`;
const listKey = (key: string) => `list:${key}`;

/** The Chat SDK's state over WorkBot's database. */
export const chatState: StateAdapter = {
  // src/lib/db.ts connects at the first query.
  connect: async () => {},
  disconnect: async () => {},

  // A thread is followed for as long as its conversation is kept, counted
  // from the last message: the bot subscribes again at each one.
  subscribe: (thread) =>
    put(threadKey(thread), true, settings.retentionDays.conversations * DAY),
  unsubscribe: async (thread) => void (await remove(threadKey(thread))),
  isSubscribed: async (thread) => (await read(threadKey(thread))) !== null,

  acquireLock: async (thread, ttlMs) => {
    const lock: Lock = {
      threadId: thread,
      token: randomUUID(),
      expiresAt: Date.now() + ttlMs,
    };
    return (await putNew(lockKey(thread), lock.token, ttlMs)) ? lock : null;
  },
  extendLock: async ({ threadId, token }, ttlMs) => {
    const rows = await query(
      `update chat_state set expires_at = ${until("$3")}
       where key = $1 and value = to_jsonb($2::text) and ${LIVE} returning 1`,
      [lockKey(threadId), token, ttlMs],
    );
    return rows.length > 0;
  },
  releaseLock: async ({ threadId, token }) => {
    await query(
      "delete from chat_state where key = $1 and value = to_jsonb($2::text)",
      [lockKey(threadId), token],
    );
  },
  forceReleaseLock: async (thread) => void (await remove(lockKey(thread))),

  get: (key) => read(valueKey(key)),
  set: (key, value, ttlMs) => put(valueKey(key), value, ttlMs),
  setIfNotExists: (key, value, ttlMs) => putNew(valueKey(key), value, ttlMs),
  delete: async (key) => void (await remove(valueKey(key))),

  appendToList: async (key, value, { maxLength, ttlMs } = {}) =>
    void (await push(listKey(key), value, ttlMs, maxLength)),
  getList: async <T>(key: string) => (await read<T[]>(listKey(key))) ?? [],

  enqueue: (thread, entry, maxSize) =>
    push(queueKey(thread), entry, entry.expiresAt - entry.enqueuedAt, maxSize),
  dequeue: async (thread) => {
    // The head is read from the row as it was, locked, so 2 readers at once
    // get 2 entries.
    const [row] = await query<{ head: never }>(
      `update chat_state set value = chat_state.value - 0
       from (select value->0 as head from chat_state
             where key = $1 and ${LIVE} and jsonb_array_length(value) > 0
             for update) as old
       where key = $1 returning old.head`,
      [queueKey(thread)],
    );
    return row?.head ?? null;
  },
  queueDepth: async (thread) =>
    (await read<unknown[]>(queueKey(thread)))?.length ?? 0,
};
