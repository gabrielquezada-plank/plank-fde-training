import { generateText, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BadRequest, GetResponse } from "@/app/api/chat/types";
import { prepare } from "@/lib/assistant";
import { createUser, issueKey } from "@/lib/auth";
import { query } from "@/lib/db";
import * as history from "@/lib/history";
import { withTrace } from "@/lib/tracing";

// The web chat over the server's copy of the conversation. WhatsApp's turns
// are written straight into the table, as its channel will.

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
// An ended reply's copy waits a second for its readers; there are none here.
vi.mock("node:timers/promises", () => ({
  setTimeout: () => new Promise((resolve) => setTimeout(resolve, 5)),
}));
vi.mock("@/lib/routing", async (original) => ({
  ...(await original<typeof import("@/lib/routing")>()),
  modelFor: () => model.current,
}));

const { GET, POST } = await import("@/app/api/chat/route");

const usage = {
  inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};
const finishReason = { unified: "stop" as const, raw: undefined };

/** Answers with this text, whole or streamed; `fails` breaks off halfway. */
const says = (text: string, fails = false) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text }],
      finishReason,
      usage,
      warnings: [],
    }),
    doStream: async () => ({
      stream: new ReadableStream({
        start(c) {
          c.enqueue({ type: "text-start", id: "t" });
          c.enqueue({ type: "text-delta", id: "t", delta: text });
          if (fails) c.enqueue({ type: "error", error: new Error("cut") });
          else {
            c.enqueue({ type: "text-end", id: "t" });
            c.enqueue({ type: "finish", finishReason, usage });
          }
          c.close();
        },
      }),
    }),
  });

const message = (
  id: string,
  role: "user" | "assistant",
  text: string,
): UIMessage => ({ id, role, parts: [{ type: "text", text }] });

const request = (messages: unknown[], key?: string, id = "c1") =>
  new Request("http://localhost/api/chat", {
    method: "POST",
    headers: key ? { authorization: `Bearer ${key}` } : {},
    body: JSON.stringify({ id, messages }),
  });

/** Sends the messages; returns what the model read, and the reply's id. */
async function ask(messages: unknown[], key?: string, reply = says("Yes.")) {
  model.current = reply;
  const response = await POST(request(messages, key));
  const body = await response.text();
  await Promise.all(pending.splice(0));
  return {
    read: textsOf(reply.doStreamCalls[0].prompt),
    replyId: body.match(/"type":"start","messageId":"([^"]+)"/)?.[1],
  };
}
const textsOf = (prompt: { role: string; content: unknown }[]) =>
  prompt
    .filter(({ role }) => role !== "system")
    .flatMap(({ content }) =>
      (content as { type: string; text?: string }[]).map(
        (part) => part.text ?? part.type,
      ),
    );

const stored = async (person = "ana") =>
  (await history.readConversation("c1", person))?.map(({ id }) => id);

const q1 = message("q1", "user", "Can you deliver cement on Friday?");
const r1 = message("r1", "assistant", "I can't confirm Friday.");
const w1 = message("w1", "user", "Add 10 bags of sand.");
const w2 = message("w2", "assistant", "I can't change the order.");
const q2 = message("q2", "user", "What did I ask for?");

beforeEach(async () => {
  for (const table of ["conversations", "rate_limits", "users"]) {
    await query(`delete from ${table}`);
  }
  visitor.id = "ana";
  pending.length = 0;
});

describe("POST /api/chat over the server's copy", () => {
  it("sends the model the WhatsApp turns that the browser doesn't have", async () => {
    await history.openConversation("c1", "ana");
    await history.addMessages("c1", "ana", "web", [q1, r1]);
    await history.addMessages("c1", "ana", "whatsapp", [w1, w2]);

    const { read, replyId } = await ask([q1, r1, q2]);

    expect(read).toEqual([q1, r1, w1, w2, q2].map((m) => textOf(m)));
    expect(await stored()).toEqual(["q1", "r1", "w1", "w2", "q2", replyId]);
  });

  it("holds the reply under the id the browser got, so it is never doubled", async () => {
    const { replyId } = await ask([q1]);
    const { read } = await ask([
      q1,
      message(replyId!, "assistant", "Yes."),
      q2,
    ]);
    expect(read).toEqual([textOf(q1), "Yes.", textOf(q2)]);
  });

  it("takes a turn whose save has not landed from the browser", async () => {
    await history.openConversation("c1", "ana");
    const { read, replyId } = await ask([q1, r1, q2]);
    expect(read).toEqual([q1, r1, q2].map((m) => textOf(m)));
    // And it lands with this one.
    expect(await stored()).toEqual(["q1", "r1", "q2", replyId]);
  });

  it("saves nothing of a turn that failed", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await ask([q1], undefined, says("I can", true));
    expect(await stored()).toEqual([]);

    error.mockRestore();

    // The half reply is in the browser, and comes with the next question.
    const half = message("half", "assistant", "I can");
    expect((await ask([q1, half, q2])).read).toContain("I can");
    expect(await stored()).toHaveLength(4);
  });

  it("saves the whole reply when the page closes in the middle of it", async () => {
    model.current = says("I can.");
    const body = (await POST(request([q1]))).body!.getReader();
    await body.read();
    await body.cancel();
    await Promise.all(pending.splice(0));
    const saved = await history.readConversation("c1", "ana");
    expect(saved?.map(textOf)).toEqual([textOf(q1), "I can."]);
  });

  it("answers a question sent again after its reply was saved", async () => {
    const { replyId } = await ask([q1]);
    const again = await ask([q1]);
    expect(again.read.at(-1)).toBe(textOf(q1));
    expect(await stored()).toEqual(["q1", replyId, again.replyId]);
  });

  it("neither reads nor changes another person's conversation", async () => {
    await history.openConversation("c1", "bo");
    await history.addMessages("c1", "bo", "web", [q1, r1]);
    const { read } = await ask([q2]);
    expect(read).toEqual([textOf(q2)]);
    expect(await stored("bo")).toEqual(["q1", "r1"]);
    expect(await stored()).toBeUndefined();
  });

  it("stores nothing for a caller with neither a user nor a cookie", async () => {
    visitor.id = undefined;
    await ask([q1]);
    expect(await query("select 1 from conversations")).toEqual([]);
  });

  it("leaves out a stored call to a tool this role isn't offered, and a message that no longer fits its tool", async () => {
    const user = await createUser({
      name: "V",
      kind: "person",
      role: "viewer",
    });
    const person = `user:${user.id}`;
    const call = (id: string, tool: string, input: unknown) => ({
      id,
      role: "assistant" as const,
      parts: [
        {
          type: `tool-${tool}`,
          toolCallId: id,
          state: "output-available",
          input,
          output: "done",
        },
      ],
    });
    await history.openConversation("c1", person);
    await history.addMessages("c1", person, "web", [
      q1,
      call("t1", "save_note", { text: "x" }),
      call("t2", "calculator", { sum: 1 }),
      r1,
    ] as UIMessage[]);

    const { read } = await ask([q2], await issueKey(user.id));

    expect(read).toEqual([q1, r1, q2].map((m) => textOf(m)));
    expect(await stored(person)).toHaveLength(6);
  });

  it("answers from the browser's copy when the server's can't be read", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const open = vi
      .spyOn(history, "openConversation")
      .mockRejectedValue(new Error("db down"));
    expect((await ask([q1, r1, q2])).read).toHaveLength(3);
    open.mockRestore();
    error.mockRestore();
  });
});

describe("GET /api/chat", () => {
  const get = (search: string) =>
    GET(new Request(`http://localhost/api/chat${search}`));

  it("returns the caller's conversation, and 404 for anyone else's", async () => {
    await history.openConversation("c1", "ana");
    await history.addMessages("c1", "ana", "whatsapp", [w1]);
    const response = await get("?id=c1");
    expect(response.status).toBe(200);
    expect(GetResponse.parse(await response.json()).messages).toEqual([
      { ...w1, metadata: { channel: "whatsapp" } },
    ]);

    for (const id of ["bo", undefined]) {
      visitor.id = id;
      expect((await get("?id=c1")).status).toBe(404);
    }
  });

  it("answers 400 without an id", async () => {
    const response = await get("");
    expect(response.status).toBe(400);
    expect(BadRequest.parse(await response.json()).issues[0].path).toEqual([
      "id",
    ]);
  });
});

describe("prepare", () => {
  it("gives a channel that waits the request the web streams, prompt first", async () => {
    const streamed = says("Yes.");
    await ask([q1, r1, q2], undefined, streamed);

    const awaited = says("Yes.");
    model.current = awaited;
    const turn = await prepare({
      person: "ana",
      caller: "ana",
      conversation: { id: "c1", owner: "ana", channel: "web" },
      messages: [q1, r1, q2],
    });
    const { text } = await withTrace(turn.trace, () =>
      generateText(turn.settings),
    );

    expect(text).toBe("Yes.");
    const [web, waits] = [
      streamed.doStreamCalls[0],
      awaited.doGenerateCalls[0],
    ];
    expect(waits.prompt).toEqual(web.prompt);
    expect(waits.tools).toEqual(web.tools);
    // The web has no line of its own: its prompt is the one that was measured.
    expect(web.prompt.filter(({ role }) => role === "system")).toHaveLength(1);
    expect(waits.prompt[0]).toMatchObject({
      role: "system",
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    });
  });
});

function textOf(message: UIMessage) {
  return message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
}
