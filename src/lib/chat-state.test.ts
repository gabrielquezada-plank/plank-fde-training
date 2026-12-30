import type { QueueEntry } from "chat";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chatState as state } from "@/lib/chat-state";
import { settings } from "@/lib/customer";
import { query } from "@/lib/db";

const tenant = vi.hoisted(() => ({ current: "fieldstone-supply" }));
vi.mock("@/lib/env", async (original) =>
  Object.defineProperty({ ...(await original<object>()) }, "CUSTOMER", {
    get: () => tenant.current,
    enumerable: true,
  }),
);

const T = "slack:C1:1.1";
const MINUTE = 60_000;
const expire = () =>
  query("update chat_state set expires_at = now() - interval '1 second'");
const entry = (n: number) =>
  ({
    message: { n },
    enqueuedAt: Date.now(),
    expiresAt: Date.now() + MINUTE,
  }) as unknown as QueueEntry;

beforeEach(async () => {
  tenant.current = "fieldstone-supply";
  await query("delete from chat_state");
});

describe("the threads it follows", () => {
  it("are kept as long as a conversation, and end on request", async () => {
    expect(await state.isSubscribed(T)).toBe(false);
    await state.subscribe(T);
    await state.subscribe(T);
    expect(await state.isSubscribed(T)).toBe(true);
    const [{ days }] = await query<{ days: number }>(
      `select round(extract(epoch from expires_at - now()) / 86400)::int as days
       from chat_state`,
    );
    expect(days).toBe(settings.retentionDays.conversations);
    await state.unsubscribe(T);
    expect(await state.isSubscribed(T)).toBe(false);
  });
});

describe("a lock", () => {
  it("goes to one of several at once", async () => {
    const locks = await Promise.all(
      Array.from({ length: 5 }, () => state.acquireLock(T, MINUTE)),
    );
    expect(locks.filter(Boolean)).toHaveLength(1);
  });

  it("is extended and released with its own token only", async () => {
    const lock = (await state.acquireLock(T, MINUTE))!;
    const forged = { ...lock, token: "another" };
    expect(await state.extendLock(forged, MINUTE)).toBe(false);
    await state.releaseLock(forged);
    expect(await state.acquireLock(T, MINUTE)).toBeNull();
    expect(await state.extendLock(lock, MINUTE)).toBe(true);
    await state.releaseLock(lock);
    expect(await state.acquireLock(T, MINUTE)).not.toBeNull();
  });

  it("is free once it expires, and the old holder can't take it back", async () => {
    const old = (await state.acquireLock(T, MINUTE))!;
    await expire();
    expect(await state.extendLock(old, MINUTE)).toBe(false);
    const taken = (await state.acquireLock(T, MINUTE))!;
    await state.releaseLock(old);
    expect(await state.extendLock(taken, MINUTE)).toBe(true);
    await state.forceReleaseLock(T);
    expect(await state.acquireLock(T, MINUTE)).not.toBeNull();
  });
});

describe("a value", () => {
  it("is read as it was written, until it expires or is deleted", async () => {
    for (const value of [{ a: [1, "é"] }, "text", 0, false, ["x"]]) {
      await state.set("k", value);
      expect(await state.get("k")).toEqual(value);
    }
    await state.set("k", 1, MINUTE);
    await expire();
    expect(await state.get("k")).toBeNull();
    await state.set("k", 2);
    await state.delete("k");
    expect(await state.get("k")).toBeNull();
  });

  it("is set once by several at once, and again after it expires", async () => {
    const set = () => state.setIfNotExists("k", true, MINUTE);
    const won = await Promise.all([set(), set(), set()]);
    expect(won.filter(Boolean)).toHaveLength(1);
    await expire();
    expect(await set()).toBe(true);
  });
});

describe("a list", () => {
  it("keeps the newest in order, lists inside it whole, and starts over once expired", async () => {
    for (const value of [1, [2, 3], { n: 4 }]) {
      await state.appendToList("l", value, { maxLength: 2, ttlMs: MINUTE });
    }
    expect(await state.getList("l")).toEqual([[2, 3], { n: 4 }]);
    await expire();
    expect(await state.getList("l")).toEqual([]);
    await state.appendToList("l", 5);
    await state.appendToList("l", 6);
    expect(await state.getList("l")).toEqual([5, 6]);
  });
});

describe("a queue", () => {
  it("gives the oldest first, and drops the oldest over its size", async () => {
    expect(await state.dequeue(T)).toBeNull();
    const depths = [];
    for (const n of [1, 2, 3]) depths.push(await state.enqueue(T, entry(n), 2));
    expect(depths).toEqual([1, 2, 2]);
    expect(await state.queueDepth(T)).toBe(2);
    expect(await state.dequeue(T)).toMatchObject({ message: { n: 2 } });
    expect(await state.dequeue(T)).toMatchObject({ message: { n: 3 } });
    expect(await state.dequeue(T)).toBeNull();
    expect(await state.queueDepth(T)).toBe(0);
  });

  it("gives each entry once to several at once", async () => {
    for (let n = 0; n < 6; n++) await state.enqueue(T, entry(n), 10);
    const taken = await Promise.all(
      Array.from({ length: 8 }, () => state.dequeue(T)),
    );
    const numbers = taken.flatMap((e) =>
      e ? [(e.message as unknown as { n: number }).n] : [],
    );
    expect(numbers.sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

it("keeps 2 tenants apart in the same thread", async () => {
  await state.subscribe(T);
  await state.set("k", "ours");
  const lock = await state.acquireLock(T, MINUTE);
  tenant.current = "harbor-dental";
  expect(await state.isSubscribed(T)).toBe(false);
  expect(await state.get("k")).toBeNull();
  expect(await state.extendLock(lock!, MINUTE)).toBe(false);
  expect(await state.acquireLock(T, MINUTE)).not.toBeNull();
  await query("delete from chat_state");
});
