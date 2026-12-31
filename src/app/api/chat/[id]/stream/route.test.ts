import type { UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createUser, issueKey } from "@/lib/auth";
import { query } from "@/lib/db";
import * as history from "@/lib/history";
import { replyUnderWay } from "@/lib/resumable";

// A reply picked up by another request while the first one still writes it.

const visitor = vi.hoisted(() => ({ id: "ana" as string | undefined }));
const model = vi.hoisted(() => ({ current: undefined as unknown }));
const pending = vi.hoisted(() => [] as Promise<unknown>[]);

vi.mock("@/lib/visitor", async (original) => ({
  ...(await original<typeof import("@/lib/visitor")>()),
  visitorId: async () => visitor.id,
}));
vi.mock("next/server", () => ({
  after: (work: Promise<unknown>) => pending.push(work),
}));
vi.mock("@/lib/memory", async (original) => ({
  ...(await original<typeof import("@/lib/memory")>()),
  extractMemories: async () => [],
}));
vi.mock("@/lib/routing", async (original) => ({
  ...(await original<typeof import("@/lib/routing")>()),
  modelFor: () => model.current,
}));

const { POST } = await import("@/app/api/chat/route");
const { GET, DELETE } = await import("@/app/api/chat/[id]/stream/route");

const usage = {
  inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

/** A model that says one word each time the test lets it, until it finishes. */
function slowModel() {
  let push!: ReadableStreamDefaultController<unknown>;
  let signal: AbortSignal | undefined;
  const stream = new ReadableStream({ start: (c) => void (push = c) });
  push.enqueue({ type: "text-start", id: "t" });
  model.current = new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => {
      signal = abortSignal;
      abortSignal?.addEventListener("abort", () =>
        push.error(abortSignal.reason),
      );
      return { stream: stream as never };
    },
  });
  return {
    say: (delta: string) =>
      push.enqueue({ type: "text-delta", id: "t", delta }),
    finish() {
      push.enqueue({ type: "text-end", id: "t" });
      push.enqueue({
        type: "finish",
        finishReason: { unified: "stop", raw: undefined },
        usage,
      });
      push.close();
    },
    stopped: () => signal?.aborted,
  };
}

const ask = (id = "c1", key?: string, question = "q1") =>
  POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: key ? { authorization: `Bearer ${key}` } : {},
      body: JSON.stringify({
        id,
        messages: [
          {
            id: question,
            role: "user",
            parts: [{ type: "text", text: "Hi?" }],
          },
        ] satisfies UIMessage[],
      }),
    }),
  );
const call = (
  method: "GET" | "DELETE",
  { id = "c1", search = "", key }: Record<string, string | undefined> = {},
) =>
  (method === "GET" ? GET : DELETE)(
    new Request(`http://localhost/api/chat/${id}/stream${search}`, {
      method,
      headers: key ? { authorization: `Bearer ${key}` } : {},
    }),
    { params: Promise.resolve({ id: id! }) },
  );

const written = async () =>
  (
    await query<{ body: string | null }>(
      "select body from reply_parts order by reply, n",
    )
  )
    .map(({ body }) => body ?? "")
    .join("");
const until = (check: () => unknown) =>
  vi.waitFor(async () => expect(await check()).toBeTruthy(), {
    timeout: 4_000,
    interval: 20,
  });
const settle = () => Promise.all(pending.splice(0));
const textIn = (body: string) =>
  [...body.matchAll(/"delta":"([^"]*)"/g)].map(([, text]) => text).join("");

beforeEach(async () => {
  for (const table of [
    "reply_parts",
    "conversations",
    "rate_limits",
    "users",
  ]) {
    await query(`delete from ${table}`);
  }
  visitor.id = "ana";
  pending.length = 0;
});

describe("GET /api/chat/<id>/stream", () => {
  it("gives a reply cut off midway whole, then answers 204 with the turn saved", async () => {
    const words = slowModel();
    const page = (await ask()).body!.getReader();
    words.say("The office ");
    await until(async () => (await written()).includes("office"));
    // The page reloads: its connection goes, and a new page asks.
    await page.read();
    await page.cancel();

    const again = await call("GET");
    expect(again.status).toBe(200);
    expect(again.headers.get("content-type")).toBe("text/event-stream");
    const body = again.text();
    words.say("opens at 9.");
    words.finish();

    const replay = await body;
    expect(textIn(replay)).toBe("The office opens at 9.");
    expect(replay.match(/"type":"start"/g)).toHaveLength(1);
    expect(replay).toContain("[DONE]");

    expect((await call("GET")).status).toBe(204);
    const saved = await history.readConversation("c1", "ana");
    expect(saved?.map(({ role }) => role)).toEqual(["user", "assistant"]);
    expect(replay).toContain(saved![1].id);
    await settle();
    expect(await query("select 1 from reply_parts")).toEqual([]);
  });

  it("answers anyone else, signed out or in, as if there were no reply", async () => {
    const user = await createUser({
      name: "V",
      kind: "person",
      role: "viewer",
    });
    const key = await issueKey(user.id);
    const words = slowModel();
    const page = await ask("c1", key);
    words.say("Internal.");
    await until(async () => (await written()).includes("Internal"));

    // The same browser after a sign-out, and one with no cookie.
    expect((await call("GET")).status).toBe(204);
    visitor.id = undefined;
    expect((await call("GET")).status).toBe(204);
    expect((await call("GET", { id: "c2", key })).status).toBe(204);
    const own = await call("GET", { key });
    expect(own.status).toBe(200);

    words.finish();
    expect(textIn(await own.text())).toBe("Internal.");
    await page.text();
    await settle();
  });

  it("keeps no copy for a caller with neither a user nor a cookie", async () => {
    visitor.id = undefined;
    const words = slowModel();
    const page = await ask();
    words.say("Hello.");
    words.finish();
    expect(textIn(await page.text())).toBe("Hello.");
    expect(await query("select 1 from reply_parts")).toEqual([]);
  });

  it("refuses an id that is too long", async () => {
    expect((await call("GET", { id: "x".repeat(101) })).status).toBe(400);
  });
});

describe("DELETE /api/chat/<id>/stream", () => {
  it("stops the model, and saves nothing of the reply", async () => {
    const words = slowModel();
    const page = await ask();
    words.say("A long ");
    await until(async () => (await written()).includes("long"));
    const { reply } = (await replyUnderWay("ana"))!;

    // A stop meant for another reply, and one from someone else.
    await call("DELETE", { search: "?reply=older" });
    visitor.id = "bo";
    await call("DELETE", { search: `?reply=${reply}` });
    visitor.id = "ana";
    expect(await replyUnderWay("ana")).toBeDefined();

    const stop = await call("DELETE", { search: `?reply=${reply}` });
    expect(stop.status).toBe(204);
    expect((await call("GET")).status).toBe(204);
    // With no more text, the empty part of each second finds out.
    await until(() => words.stopped());
    await page.text();
    await settle();
    expect(await history.readConversation("c1", "ana")).toEqual([]);
    expect(await query("select 1 from reply_parts")).toEqual([]);
  });

  it("answers 400 without the reply's id", async () => {
    expect((await call("DELETE")).status).toBe(400);
  });
});

describe("deleting a conversation", () => {
  it("stops its reply, and doesn't bring the conversation back", async () => {
    const words = slowModel();
    const page = await ask();
    words.say("A long ");
    await until(async () => (await written()).includes("long"));
    await history.deleteConversation("c1", "ana");
    await until(() => words.stopped());
    await page.text();
    await settle();
    expect(await query("select 1 from conversations")).toEqual([]);
    expect(await query("select 1 from reply_parts")).toEqual([]);
  });
});
