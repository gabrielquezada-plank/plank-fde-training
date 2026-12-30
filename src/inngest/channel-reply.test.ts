import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { InngestTestEngine } from "@inngest/test";
import { MockLanguageModelV4 } from "ai/test";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createUser, issueKey } from "@/lib/auth";
import { linkCode, senderOf } from "@/lib/channels";
import { query } from "@/lib/db";
import { addMessages, openConversation, readConversation } from "@/lib/history";
import { deliver, giveUp, listOutbound } from "@/lib/outbound";
import { CHAT_BURST } from "@/lib/rate-limit";
import { listRequests } from "@/lib/requests";

// The whole path of a message from a phone: the signed webhook, the workflow,
// and the send to a stand-in for Twilio's Messaging API on this machine.

const env = vi.hoisted(() => ({
  APP_URL: "https://workbot.example" as string | undefined,
  TWILIO_ACCOUNT_SID: "AC-test" as string | undefined,
  TWILIO_AUTH_TOKEN: "12345" as string | undefined,
  TWILIO_API_URL: "",
  TWILIO_TEMPLATE_SID: undefined as string | undefined,
}));
vi.mock("@/lib/env", async (original) =>
  Object.defineProperties(
    { ...(await original<object>()) },
    Object.fromEntries(
      Object.keys(env).map((name) => [
        name,
        { get: () => env[name as keyof typeof env], enumerable: true },
      ]),
    ),
  ),
);
vi.mock("@/lib/customer", async (original) => {
  const real = await original<typeof import("@/lib/customer")>();
  const numbers = { whatsapp: "+15105550100", sms: "+15105550101" };
  return { ...real, customer: { ...real.customer, numbers } };
});
const model = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@/lib/routing", async (original) => ({
  ...(await original<typeof import("@/lib/routing")>()),
  modelFor: () => model.current,
}));
const learned = vi.hoisted(() => vi.fn(async () => []));
vi.mock("@/lib/memory", async (original) => ({
  ...(await original<typeof import("@/lib/memory")>()),
  extractMemories: learned,
}));

const { inngest } = await import("@/inngest/client");
const { channelReply } = await import("@/inngest/channel-reply");
const { POST } = await import("@/app/api/webhooks/twilio/route");
const { POST: STATUS } = await import("@/app/api/webhooks/twilio/status/route");
const send = vi.spyOn(inngest, "send");

/** What the stand-in answers next, and what it was sent. */
const script: [number, object][] = [];
const requests: Record<string, string>[] = [];
let twilio: Server;
let sent = 0;
beforeAll(async () => {
  twilio = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      requests.push({
        path: request.url!,
        auth: request.headers.authorization!,
        ...Object.fromEntries(new URLSearchParams(body)),
      });
      const [status, json] = script.shift() ?? [
        201,
        { sid: sid(900 + sent++) },
      ];
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(json));
    });
  });
  await new Promise<void>((done) => twilio.listen(0, "127.0.0.1", done));
  env.TWILIO_API_URL = `http://127.0.0.1:${(twilio.address() as AddressInfo).port}`;
});
afterAll(() => void twilio.close());

const usage = {
  inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};
type Step = string | { tool: string; input: object };
/** The model's next answers, the last one again and again. */
function says(...steps: Step[]) {
  const mock = new MockLanguageModelV4({
    doGenerate: async () => {
      const step = steps.length > 1 ? steps.shift()! : steps[0];
      const text = typeof step === "string";
      return {
        content: [
          text
            ? { type: "text", text: step }
            : {
                type: "tool-call",
                toolCallId: crypto.randomUUID(),
                toolName: step.tool,
                input: JSON.stringify(step.input),
              },
        ],
        finishReason: {
          unified: text ? "stop" : "tool-calls",
          raw: undefined,
        },
        usage,
        warnings: [],
      };
    },
  });
  model.current = mock;
  return mock.doGenerateCalls;
}

const sid = (n: number) => `SM${String(n).padStart(32, "0")}`;
const PHONE = "+15105550142";
const WHATSAPP = `whatsapp:${PHONE}`;
let next = 1;

function signed(path: string, params: Record<string, string>, change = {}) {
  const url = `https://workbot.example${path}`;
  const data = Object.keys(params)
    .sort()
    .map((name) => name + params[name])
    .join("");
  return new Request(`http://10.0.0.7:3000${path}`, {
    method: "POST",
    headers: {
      "x-twilio-signature": createHmac("sha1", "12345")
        .update(url + data)
        .digest("base64"),
    },
    body: new URLSearchParams({ ...params, ...change }),
  });
}
const message = (Body: string, From = WHATSAPP, MessageSid = sid(next++)) => ({
  MessageSid,
  From,
  To: "whatsapp:+15105550100",
  Body,
  NumMedia: "0",
});

/** Runs the workflow for each event the webhook sent. */
async function run() {
  const results = [];
  for (const [event] of send.mock.calls.splice(0)) {
    const { result, error } = await new InngestTestEngine({
      function: channelReply,
    }).execute({ events: [event] as never });
    results.push(error ?? result);
  }
  return results;
}
/** One message, from the webhook to the send. */
async function write(text: string, from = WHATSAPP) {
  expect(
    (await POST(signed("/api/webhooks/twilio", message(text, from)))).status,
  ).toBe(200);
  return (await run())[0];
}
const report = (
  id: string,
  of: string,
  MessageStatus: string,
  ErrorCode?: string,
) =>
  STATUS(
    signed(`/api/webhooks/twilio/status?id=${id}`, {
      MessageSid: of,
      MessageStatus,
      ...(ErrorCode && { ErrorCode }),
    }),
  );
const bodies = () => requests.map(({ Body }) => Body);

beforeEach(async () => {
  for (const table of [
    "inbound",
    "outbound",
    "channels",
    "link_codes",
    "conversations",
    "requests",
    "rate_limits",
    "users",
    "traces",
  ]) {
    await query(`delete from ${table}`);
  }
  Object.assign(env, {
    APP_URL: "https://workbot.example",
    TWILIO_ACCOUNT_SID: "AC-test",
    TWILIO_AUTH_TOKEN: "12345",
    TWILIO_TEMPLATE_SID: undefined,
  });
  script.length = 0;
  requests.length = 0;
  learned.mockClear();
  send.mockReset().mockResolvedValue({ ids: [] });
  says("Yes, by freight.");
});

describe("a signed message", () => {
  it("is answered at once with empty TwiML, and its reply is sent by the workflow", async () => {
    const response = await POST(
      signed("/api/webhooks/twilio", message("Do you deliver?")),
    );
    expect(response.headers.get("content-type")).toBe("text/xml");
    expect(await response.text()).toBe("<Response/>");
    expect(requests).toEqual([]);
    // The event says nothing about who wrote, or what.
    expect(JSON.stringify(send.mock.calls)).not.toMatch(/5105550142|deliver/);

    expect(await run()).toEqual([{ status: "accepted" }]);
    const [reply] = await listOutbound();
    expect(requests).toEqual([
      {
        path: "/2010-04-01/Accounts/AC-test/Messages.json",
        auth: `Basic ${Buffer.from("AC-test:12345").toString("base64")}`,
        To: WHATSAPP,
        From: "whatsapp:+15105550100",
        Body: "Yes, by freight.",
        StatusCallback: `https://workbot.example/api/webhooks/twilio/status?id=${reply.id}`,
      },
    ]);
    expect(reply).toMatchObject({ status: "accepted", person: WHATSAPP });
    expect(learned).toHaveBeenCalledOnce();
  });

  it("goes through 4 steps, and none hands Inngest what anyone wrote", async () => {
    await POST(signed("/api/webhooks/twilio", message("Do you deliver?")));
    const [[event]] = send.mock.calls.splice(0);
    const { state } = await new InngestTestEngine({
      function: channelReply,
    }).execute({ events: [event] as never });
    // The engine names each step by a hash, so only the outputs are compared.
    const outputs = await Promise.all(Object.values(state));
    const [{ id }] = await listOutbound();
    expect(outputs).toHaveLength(4);
    expect(outputs).toEqual(
      expect.arrayContaining([{ by: "assistant" }, id, "accepted", null]),
    );
  });

  it("does nothing when it's altered, unsigned or signed for another address", async () => {
    const good = message("Do you deliver?");
    const altered = signed("/api/webhooks/twilio", good, { Body: "Refund me" });
    const unsigned = signed("/api/webhooks/twilio", good);
    unsigned.headers.delete("x-twilio-signature");
    const elsewhere = signed("/api/webhooks/twilio?x=1", good);
    const moved = new Request(
      "http://localhost/api/webhooks/twilio",
      elsewhere,
    );
    for (const request of [altered, unsigned, moved]) {
      expect((await POST(request)).status).toBe(401);
    }
    const [reply] = [crypto.randomUUID()];
    const status = signed(
      `/api/webhooks/twilio/status?id=${reply}`,
      {
        MessageSid: sid(1),
        MessageStatus: "sent",
      },
      { MessageStatus: "failed" },
    );
    expect((await STATUS(status)).status).toBe(401);
    expect(send).not.toHaveBeenCalled();
    expect(await query("select 1 from inbound")).toEqual([]);
  });

  it.each(["APP_URL", "TWILIO_AUTH_TOKEN"] as const)(
    "is refused with 503 without %s",
    async (name) => {
      env[name] = undefined;
      const request = signed("/api/webhooks/twilio", message("Hi"));
      expect((await POST(request)).status).toBe(503);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it("is answered once when Twilio delivers it twice", async () => {
    const calls = says("Yes.");
    const same = message("Do you deliver?");
    await POST(signed("/api/webhooks/twilio", same));
    await POST(signed("/api/webhooks/twilio", same));
    // Inngest starts one run for the 2 events, which share an id. Even if it
    // didn't, the second would find the first's reply.
    const ids = send.mock.calls.map(([event]) => (event as { id: string }).id);
    expect(ids).toEqual([same.MessageSid, same.MessageSid]);
    await run();
    expect(calls).toHaveLength(1);
    expect(requests).toHaveLength(1);
  });

  it("is taken and left alone when it comes from a short code", async () => {
    const request = signed(
      "/api/webhooks/twilio",
      message("Your code", "72975"),
    );
    expect((await POST(request)).status).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("the conversation", () => {
  it("goes on from the web on a linked phone, marked with its channel", async () => {
    const ana = "5f0c2a1e-0000-4000-8000-000000000001";
    await openConversation("c1", ana);
    await addMessages("c1", ana, "web", [
      { id: "q1", role: "user", parts: [{ type: "text", text: "40 bags?" }] },
    ]);
    await write(`link ${await linkCode(ana, "c1")}`);
    expect(bodies()[0]).toMatch(/^Linked\./);

    const calls = says("40 bags.");
    await write("What did I ask for?");
    expect(JSON.stringify(calls[0].prompt)).toContain("40 bags?");
    const kept = (await readConversation("c1", ana))!;
    expect(kept.map(({ metadata }) => metadata)).toEqual(
      ["web", "whatsapp", "whatsapp"].map((channel) => ({ channel })),
    );
    // Linking isn't something the assistant said.
    expect(JSON.stringify(kept)).not.toContain("Linked");
  });

  it("offers a linked employee the tools of their role, and a stranger the public's", async () => {
    const offered = async () => {
      const calls = says("Yes.");
      await write("Hi");
      return calls[0].tools!.map(({ name }) => name);
    };
    expect(await offered()).not.toContain("save_note");
    const user = await createUser({ name: "A", kind: "person", role: "agent" });
    await issueKey(user.id);
    await write(`link ${await linkCode(`user:${user.id}`, "c2")}`);
    expect(await offered()).toContain("save_note");
  });

  it("asks for text when there is none, without the model", async () => {
    const calls = says("Yes.");
    await write("");
    expect(bodies()[0]).toMatch(/can only read text on WhatsApp/);
    expect(calls).toHaveLength(0);
    expect(learned).not.toHaveBeenCalled();
  });

  it("gets one notice over the limit, and then silence", async () => {
    const calls = says("Yes.");
    for (let i = 0; i < CHAT_BURST.limit + 3; i++) await write(`Hi ${i}`);
    expect(calls).toHaveLength(CHAT_BURST.limit);
    expect(requests).toHaveLength(CHAT_BURST.limit + 1);
    expect(bodies().at(-1)).toMatch(/a lot of messages/);
  });
});

describe("a send", () => {
  it("is repeated after a 503 and a 429, without another turn, until it's accepted", async () => {
    const calls = says("Yes.");
    script.push([503, {}], [429, { code: 20429, message: "Too many" }]);
    await POST(signed("/api/webhooks/twilio", message("Hi")));
    const [event] = send.mock.calls.pop()!;
    const again = async () => {
      send.mock.calls.push([event]);
      return (await run())[0];
    };
    expect(await again()).toBeTruthy();
    expect((await listOutbound())[0]).toMatchObject({
      status: "queued",
      error: "Twilio answered 503",
    });
    await again();
    expect((await listOutbound())[0].error).toBe("Twilio 20429: Too many");
    expect(await again()).toEqual({ status: "accepted" });
    expect((await listOutbound())[0]).toMatchObject({
      status: "accepted",
      error: null,
    });

    // Twilio's id is stored: another run sends nothing.
    await again();
    expect(requests).toHaveLength(3);
    expect(calls).toHaveLength(1);
  });

  it("fails for good on anything else, with Twilio's code and no number", async () => {
    script.push([
      400,
      { code: 21211, message: `Invalid 'To' Phone Number: ${PHONE}` },
    ]);
    expect(await write("Hi")).toEqual({ status: "failed" });
    expect((await listOutbound())[0]).toMatchObject({
      status: "failed",
      error: "Twilio 21211: Invalid 'To' Phone Number: [phone]",
    });
    expect(requests).toHaveLength(1);
  });

  it("fails at once without an account", async () => {
    env.TWILIO_ACCOUNT_SID = undefined;
    expect(await write("Hi")).toEqual({ status: "failed" });
    expect((await listOutbound())[0].error).toBe(
      "no Twilio account is configured",
    );
    expect(requests).toEqual([]);
  });

  it("is marked failed once its retries are spent, and so is a turn", async () => {
    script.push([503, {}]);
    await write("Hi");
    const [row] = await query("select reply_to from outbound");
    await giveUp(row.reply_to as string, "Twilio answered 503");
    expect((await listOutbound())[0].status).toBe("failed");

    await POST(
      signed("/api/webhooks/twilio", message("Hello", WHATSAPP, sid(777))),
    );
    await giveUp(sid(777), "overloaded");
    expect((await listOutbound())[0]).toMatchObject({
      status: "failed",
      body: "",
      error: "no reply was written: overloaded",
    });
  });
});

describe("WhatsApp's 24-hour window", () => {
  /** A reply that waited since the person wrote, sent now. */
  async function late(interval: string, from = WHATSAPP) {
    await POST(signed("/api/webhooks/twilio", message("Hi", from)));
    await query(
      `update inbound set received_at = now() - interval '${interval}'`,
    );
    return (await run())[0];
  }

  it("takes free text inside it", async () => {
    expect(await late("23 hours 59 minutes")).toEqual({ status: "accepted" });
    expect(requests[0]).toMatchObject({ Body: "Yes, by freight." });
  });

  it("takes only the template outside it, and fails without one", async () => {
    expect(await late("24 hours 1 minute")).toEqual({ status: "failed" });
    expect((await listOutbound())[0].error).toMatch(/24-hour window/);
    expect(requests).toEqual([]);

    env.TWILIO_TEMPLATE_SID = "HX-approved";
    expect(await late("24 hours 1 minute")).toEqual({ status: "accepted" });
    expect(requests[0]).toMatchObject({ ContentSid: "HX-approved" });
    expect(requests[0]).not.toHaveProperty("Body");
  });

  it("isn't SMS's", async () => {
    expect(await late("2 days", PHONE)).toEqual({ status: "accepted" });
  });
});

describe("Twilio's reports", () => {
  it("move a reply on, never back, and keep a failure's code", async () => {
    await write("Hi");
    const [{ id, sid: own }] = await listOutbound();
    const status = async () => (await listOutbound())[0].status;
    await report(id, own!, "delivered");
    expect(await status()).toBe("delivered");
    await report(id, own!, "sent");
    expect(await status()).toBe("delivered");
    await report(id, sid(5), "read");
    expect(await status()).toBe("delivered");
    await report(id, own!, "read");
    expect(await status()).toBe("read");
    expect((await report(id, own!, "something-new")).status).toBe(204);

    await write("Hi again");
    const [reply] = await listOutbound();
    await report(reply.id, reply.sid!, "undelivered", "63016");
    expect((await listOutbound())[0]).toMatchObject({
      status: "undelivered",
      error: "Twilio 63016",
    });
  });

  it("stop a second send when the first's id was never stored", async () => {
    script.push([503, {}]);
    await write("Hi");
    // Twilio took it all the same, and says so before the retry.
    const [{ id }] = await listOutbound();
    await report(id, sid(42), "sent");
    const [row] = await query("select reply_to from outbound");
    const { sender } = {
      sender: (await senderOf({ channel: "whatsapp", address: PHONE })).id,
    };
    send.mock.calls.push([
      {
        name: "channel/message-received",
        data: { id: row.reply_to, sender },
      } as never,
    ]);
    expect(await run()).toEqual([{ status: "sent" }]);
    expect(requests).toHaveLength(1);
  });
});

describe("opting out", () => {
  it.each(["STOP", "unsubscribe", "Cancel", " END ", "quit"])(
    "by %j silences the address, and START ends that",
    async (word) => {
      const calls = says("Yes.");
      expect(await write(word)).toEqual({ status: "silent" });
      expect(await write("Do you deliver?")).toEqual({ status: "silent" });
      expect(calls).toHaveLength(0);
      expect(requests).toEqual([]);
      // Another number, or this one by SMS, isn't silenced.
      expect(await write("Hi", PHONE)).toEqual({ status: "accepted" });

      await write("Start");
      expect(bodies().at(-1)).toMatch(/here again/);
      expect(await write("Do you deliver?")).toEqual({ status: "accepted" });
    },
  );

  it("holds back a reply that was already written", async () => {
    script.push([503, {}]);
    await write("Do you deliver?");
    const [{ id }] = await listOutbound();
    await write("STOP");
    // The retry of the send.
    expect(await deliver(id)).toBe("failed");
    expect((await listOutbound())[0].error).toMatch(/asked not to be/);
    expect(requests).toHaveLength(1);
  });

  it("leaves a sentence with the word to the assistant", async () => {
    expect(await write("Please cancel my order")).toEqual({
      status: "accepted",
    });
  });
});

describe("a customer who asks for a person", () => {
  const handOff = { tool: "hand_off", input: { reason: "A broken order" } };

  it.each([
    ["WhatsApp", WHATSAPP],
    ["SMS", PHONE],
  ])(
    "on %s gets a request with the transcript, and the next turn knows it",
    async (label, from) => {
      says("Yes, by freight.");
      await write("Do you deliver?", from);
      says(handOff, "A person will reply here.");
      await write("I want to talk to a person", from);
      expect(bodies().at(-1)).toBe("A person will reply here.");
      const [request] = await listRequests();
      expect(request).toMatchObject({
        title: `Hand-off from ${label}: A broken order`,
        team: "support",
      });
      expect(request.details).toContain(`Reply to: ${label}, ${PHONE}`);
      expect(request.details).toContain(
        `[${label}] Person: Do you deliver?\n[${label}] WorkBot: Yes, by freight.\n[${label}] Person: I want to talk`,
      );

      const calls = says(handOff, "It's with them already.");
      await write("Did you tell them?", from);
      const prompt = JSON.stringify(calls[0].prompt);
      expect(prompt).toContain('"toolName":"hand_off"');
      expect(prompt).toContain(`Filed request ${request.id}`);
      expect(await listRequests()).toHaveLength(1);
    },
  );

  it("keeps a failed call too, and drops one whose input didn't fit", async () => {
    says(
      { tool: "calculator", input: { expression: "1 +" } },
      { tool: "calculator", input: {} },
      "I can't work that out.",
    );
    await write("1 +?");
    const calls = says("No.");
    await write("Why?");
    const parts = calls[0].prompt.flatMap(({ content }) =>
      typeof content === "string" ? [] : content.map(({ type }) => type),
    );
    expect(parts.filter((type) => type === "tool-call")).toHaveLength(1);
    expect(parts.filter((type) => type === "tool-result")).toHaveLength(1);
    expect(JSON.stringify(calls[0].prompt)).toContain("I can't work that out.");
  });

  it("is known to be one until a user links the phone, and each channel gets its line", async () => {
    const system = async (from?: string) => {
      const calls = says("Yes.");
      await write("Hi", from);
      return JSON.stringify(
        calls[0].prompt.filter(({ role }) => role === "system").slice(1),
      );
    };
    expect(await system()).toMatch(
      /WhatsApp message.*This person is a customer/,
    );
    expect(await system(PHONE)).toMatch(/\(SMS\).*This person is a customer/);

    const user = await createUser({ name: "A", kind: "person", role: "agent" });
    await issueKey(user.id);
    await write(`link ${await linkCode(`user:${user.id}`, "c3")}`);
    const linked = await system();
    expect(linked).toContain("WhatsApp message");
    expect(linked).not.toContain("is a customer");
  });

  it("reads a reply in the marks of their channel", async () => {
    says("**Yes**, by [freight](https://example.com/f) ✅");
    await write("Do you deliver?");
    await write("Do you deliver?", PHONE);
    expect(bodies()).toEqual([
      "*Yes*, by freight (https://example.com/f) ✅",
      "Yes, by freight (https://example.com/f)",
    ]);
  });
});
