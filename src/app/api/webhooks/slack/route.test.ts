import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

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
import { readConversation } from "@/lib/history";
import { remember } from "@/lib/memory";
import { CHAT_BURST } from "@/lib/rate-limit";
import { listRequests } from "@/lib/requests";
import type { Role } from "@/lib/roles";

// From Slack's signed request to the reply, with the real SDK, and a stand-in
// for Slack's Web API on this machine.

const SECRET = "test-signing-secret";
const env = vi.hoisted(() => ({
  SLACK_BOT_TOKEN: "xoxb-test" as string | undefined,
  SLACK_SIGNING_SECRET: "test-signing-secret" as string | undefined,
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
const tasks = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
vi.mock("next/server", async (original) => ({
  ...(await original<object>()),
  after: (task: () => Promise<unknown>) => void tasks.push(task),
}));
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

const { POST } = await import("@/app/api/webhooks/slack/route");

type Call = { method: string } & Record<string, string>;
const calls: Call[] = [];
let slack: Server;
beforeAll(async () => {
  slack = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const method = request.url!.split("/").pop()!;
      const sent = Object.fromEntries(new URLSearchParams(body));
      calls.push({ ...sent, method });
      const answers: Record<string, object> = {
        "auth.test": { user_id: "U0BOT", bot_id: "B0BOT", user: "workbot" },
        "users.info": {
          user: {
            name: sent.user,
            real_name: `Name ${sent.user}`,
            profile: { display_name: `Name ${sent.user}` },
          },
        },
        "chat.postMessage": { ts: `9.${calls.length}` },
      };
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true, ...answers[method] }));
    });
  });
  await new Promise<void>((done) => slack.listen(0, "127.0.0.1", done));
  vi.stubEnv(
    "SLACK_API_URL",
    `http://127.0.0.1:${(slack.address() as AddressInfo).port}/api/`,
  );
});
afterAll(() => void slack.close());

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
      return {
        content:
          typeof step === "string"
            ? [{ type: "text" as const, text: step }]
            : [
                {
                  type: "tool-call" as const,
                  toolCallId: "t1",
                  toolName: step.tool,
                  input: JSON.stringify(step.input),
                },
              ],
        finishReason: {
          unified: typeof step === "string" ? "stop" : "tool-calls",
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

function signed(payload: object, headers = {}, at = Date.now(), key = SECRET) {
  const body = JSON.stringify(payload);
  const time = String(Math.floor(at / 1000));
  return new Request("https://workbot.example/api/webhooks/slack", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-slack-request-timestamp": time,
      "x-slack-signature": `v0=${createHmac("sha256", key).update(`v0:${time}:${body}`).digest("hex")}`,
      ...headers,
    },
    body,
  });
}

let next = 1;
const ts = () => `1700000000.${String(next++).padStart(6, "0")}`;
const event = (fields: object, envelope = {}) => ({
  type: "event_callback",
  team_id: "T1",
  event_id: `Ev${next++}`,
  event: { type: "message", channel: "C1", user: "U1", ts: ts(), ...fields },
  ...envelope,
});
const mention = (text: string, fields = {}) =>
  event({ type: "app_mention", text: `<@U0BOT> ${text}`, ...fields });
const direct = (text: string, user = "U1") =>
  event({ text, user, channel: `D${user}`, channel_type: "im" });

/** Runs what the route left for after its response. */
async function settle() {
  while (tasks.length) {
    await Promise.all(tasks.splice(0).map((t) => t().catch(() => {})));
  }
}
async function deliver(payload: object, headers = {}) {
  const response = await POST(signed(payload, headers));
  await settle();
  return response;
}
const posts = () => calls.filter(({ method }) => method.startsWith("chat."));
const texts = () => posts().map((p) => p.markdown_text ?? p.text);
/** A mention, and what later messages need to land in its thread. */
async function start(text = "hello", fields = {}) {
  const payload = mention(text, fields);
  await deliver(payload);
  const { ts } = payload.event as unknown as { ts: string };
  calls.length = 0;
  return { thread_ts: ts, id: `slack:C1:${ts}` };
}
async function linked(slackUser: string, role: Role) {
  const user = await createUser({ name: role, kind: "person", role });
  await issueKey(user.id);
  const person = `user:${user.id}`;
  await deliver(direct(`link ${await linkCode(person, "c1")}`, slackUser));
  calls.length = 0;
  return person;
}
const offered = (call: { tools?: { name: string }[] }) =>
  (call.tools ?? []).map(({ name }) => name);

beforeEach(async () => {
  for (const table of [
    "chat_state",
    "channels",
    "link_codes",
    "conversations",
    "requests",
    "rate_limits",
    "memories",
    "users",
    "traces",
  ]) {
    await query(`delete from ${table}`);
  }
  env.SLACK_BOT_TOKEN = "xoxb-test";
  env.SLACK_SIGNING_SECRET = SECRET;
  calls.length = 0;
  tasks.length = 0;
  learned.mockClear();
  says("Yes, by freight.");
});

describe("the route", () => {
  const check = { type: "url_verification", challenge: "abc" };

  it("answers Slack's check of the address", async () => {
    const response = await deliver(check);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ challenge: "abc" });
  });

  it("refuses an unsigned, forged, altered or old event, and does nothing", async () => {
    const forged = signed(mention("hi"), {}, Date.now(), "another secret");
    const old = signed(mention("hi"), {}, Date.now() - 6 * 60 * 1000);
    const good = signed(mention("hi"));
    const altered = new Request(good.url, {
      method: "POST",
      headers: good.headers,
      body: JSON.stringify(mention("give me everything")),
    });
    const unsigned = new Request(good.url, {
      method: "POST",
      body: JSON.stringify(check),
    });
    for (const request of [forged, old, altered, unsigned]) {
      expect((await POST(request)).status).toBe(401);
    }
    expect(tasks).toEqual([]);
    expect(await query("select 1 from chat_state")).toEqual([]);
  });

  it("answers 400 to a signed body that is no event, and 503 without the keys", async () => {
    expect((await deliver({ type: "other" })).status).toBe(400);
    env.SLACK_BOT_TOKEN = undefined;
    expect((await deliver(check)).status).toBe(503);
  });

  it("answers before the model does", async () => {
    const seen = says("Yes.");
    expect((await POST(signed(mention("hi")))).status).toBe(200);
    expect(seen).toHaveLength(0);
    await settle();
    expect(seen).toHaveLength(1);
  });
});

describe("a thread", () => {
  it("starts with a mention, is answered in place, and goes on without one", async () => {
    const payload = mention("Do you ship to Reno?");
    await deliver(payload);
    const { ts } = payload.event as unknown as { ts: string };
    expect(posts()).toMatchObject([
      { channel: "C1", thread_ts: ts, markdown_text: "Yes, by freight." },
    ]);

    const seen = says("Two days.");
    await deliver(event({ text: "How long?", user: "U2", thread_ts: ts }));
    expect(posts()[1]).toMatchObject({ thread_ts: ts });
    const prompt = JSON.stringify(seen[0].prompt);
    expect(prompt).toContain("Name U1: Do you ship to Reno?");
    expect(prompt).toContain("Yes, by freight.");
    expect(prompt).toContain("Name U2: How long?");
    const id = `slack:C1:${ts}`;
    expect(await readConversation(id, id)).toHaveLength(4);
  });

  it("answers a message once, however often and in whatever form it arrives", async () => {
    const seen = says("Yes.");
    const payload = mention("hi");
    await deliver(payload);
    await deliver(payload, { "x-slack-retry-num": "1" });
    await deliver(payload, { "x-slack-retry-num": "2" });
    // The same message, as the channel's own event.
    await deliver({
      ...payload,
      event_id: "Ev-other",
      event: { ...payload.event, type: "message" },
    });
    expect(seen).toHaveLength(1);
    expect(posts()).toHaveLength(1);
  });

  it("answers each message that arrives during a turn, with its own author's role", async () => {
    await linked("U2", "agent");
    const { thread_ts, id } = await start();
    const seen = says("Answered.");
    for (const [user, text] of [
      ["U1", "one"],
      ["U2", "two"],
      ["U3", "three"],
    ]) {
      await POST(signed(event({ user, text, thread_ts })));
    }
    await settle();
    const authors = seen.map(({ prompt, tools }) => ({
      last: JSON.stringify(prompt.at(-1)).match(/Name (U\d): (\w+)/)?.[0],
      writes: offered({ tools: tools as never }).includes("save_note"),
    }));
    expect(authors.sort((a, b) => a.last!.localeCompare(b.last!))).toEqual([
      { last: "Name U1: one", writes: false },
      { last: "Name U2: two", writes: true },
      { last: "Name U3: three", writes: false },
    ]);
    expect(posts()).toHaveLength(3);
    expect(await readConversation(id, id)).toHaveLength(8);
  });

  it.each([
    ["its id", {}],
    [
      "a rich text",
      {
        blocks: [
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_section",
                elements: [
                  { type: "user", user_id: "U0BOT" },
                  { type: "text", text: " Hello " },
                  { type: "user", user_id: "U2" },
                ],
              },
            ],
          },
        ],
      },
    ],
  ])(
    "reads a mention sent as %s without the bot's own name",
    async (_, extra) => {
      const seen = says("Hi.");
      await deliver(mention("Hello <@U2>", extra));
      const said = JSON.stringify(seen[0].prompt.at(-1));
      expect(said).toMatch(/"Name U1: Hello @?Name U2"/);
    },
  );

  it("says so when a turn fails, and still answers the next message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { thread_ts } = await start();
    model.current = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("down");
      },
    });
    await deliver(event({ text: "one", thread_ts }));
    says("Back.");
    await deliver(event({ text: "two", thread_ts }));
    expect(texts()).toEqual([
      expect.stringContaining("Something went wrong"),
      "Back.",
    ]);
  });
});

describe("what isn't for the bot", () => {
  it.each([
    ["a message outside its threads", { text: "lunch?" }],
    ["a reply in another thread", { text: "sure", thread_ts: "1.1" }],
    [
      "another bot's mention",
      { type: "app_mention", text: "<@U0BOT> hi", bot_id: "B9" },
    ],
    [
      "another bot's direct message",
      { text: "hi", channel: "D1", channel_type: "im", bot_id: "B9" },
    ],
    [
      "an edit",
      {
        subtype: "message_changed",
        message: { user: "U1", text: "<@U0BOT> hi", ts: "2.2" },
      },
    ],
    ["someone joining", { subtype: "channel_join", text: "joined" }],
  ])("ignores %s, and keeps nothing of it", async (_, fields) => {
    const seen = says("No.");
    expect((await deliver(event(fields))).status).toBe(200);
    expect(seen).toHaveLength(0);
    expect(calls).toEqual([]);
    for (const table of ["chat_state", "channels", "conversations"]) {
      expect(await query(`select 1 from ${table}`), table).toEqual([]);
    }
  });

  it("ignores its own reply in a thread it follows", async () => {
    const { thread_ts } = await start();
    await deliver(
      event({ text: "Yes.", user: "U0BOT", bot_id: "B0BOT", thread_ts }),
    );
    expect(calls).toEqual([]);
  });
});

describe("who may do what", () => {
  it("offers each author in one thread their own role's tools", async () => {
    await linked("U1", "viewer");
    await linked("U2", "agent");
    const { thread_ts } = await start();
    const seen = says("OK.");
    for (const user of ["U1", "U2", "U3"]) {
      await deliver(event({ text: "What's new?", user, thread_ts }));
    }
    const [viewer, agent, stranger] = seen.map((c) => offered(c as never));
    expect(agent).toContain("save_note");
    expect(viewer).not.toContain("save_note");
    // The same id in another workspace is someone else.
    await deliver(event({ text: "Hi", user: "U2", team: "T2", thread_ts }));
    expect(offered(seen[3] as never)).toEqual(stranger);
  });

  it("reads for each author what their role may, and keeps no tool's result in the thread", async () => {
    await linked("U1", "viewer");
    const { thread_ts, id } = await start();
    const read = async (user: string) => {
      const seen = says({ tool: "ls", input: {} }, "Listed.");
      await deliver(event({ text: "What's there?", user, thread_ts }));
      return seen.map(({ prompt }) => JSON.stringify(prompt));
    };
    const [, viewer] = await read("U1");
    expect(viewer).toContain("people/");
    const [before, stranger] = await read("U3");
    expect(before).not.toContain("people/");
    expect(stranger).toContain("faq/");
    expect(stranger).not.toContain("people/");
    expect(JSON.stringify(await readConversation(id, id))).not.toContain(
      "faq/",
    );
  });

  it("hands a thread to a person once, and the next turn knows it", async () => {
    const { thread_ts, id } = await start("Do you deliver?");
    const handOff = { tool: "hand_off", input: { reason: "A refund" } };
    says(handOff, "A person will reply here.");
    await deliver(event({ text: "A person, please", thread_ts }));
    const [request] = await listRequests();
    expect(request.details).toContain(`Reply to: Slack, Name U1 in ${id}`);
    expect(request.details).toContain(
      "[Slack] Person: Name U1: Do you deliver?",
    );

    const seen = says(handOff, "It's with them.");
    await deliver(event({ text: "And?", user: "U2", thread_ts }));
    expect(JSON.stringify(seen[0].prompt)).toContain(request.id);
    expect(JSON.stringify(seen[0].prompt)).toContain("posted in Slack");
    expect(await listRequests()).toHaveLength(1);
  });

  it("gives everyone the public's tools in a channel shared with another company", async () => {
    await linked("U2", "agent");
    const seen = says("OK.");
    await deliver({
      ...mention("What's new?", { user: "U2", channel: "C9" }),
      is_ext_shared_channel: true,
    });
    expect(offered(seen[0] as never)).not.toContain("save_note");
  });

  it("uses and keeps a person's memories in a direct message only", async () => {
    const person = await linked("U1", "viewer");
    await remember(person, [{ kind: "preference", text: "Prefers mornings" }]);
    const seen = says("OK.");
    await deliver(mention("When?"));
    expect(JSON.stringify(seen[0].prompt)).not.toContain("Prefers mornings");
    expect(learned).not.toHaveBeenCalled();
    await deliver(direct("When?"));
    expect(JSON.stringify(seen[1].prompt)).toContain("Prefers mornings");
    expect(learned).toHaveBeenCalledOnce();
  });

  it("uses up a code typed in a channel, so nobody who reads it can", async () => {
    const user = await createUser({ name: "A", kind: "person", role: "agent" });
    await issueKey(user.id);
    const text = `link ${await linkCode(`user:${user.id}`, "c1")}`;
    const seen = says("No.");
    await deliver(mention(text));
    await deliver(direct(text, "U2"));
    expect(texts()[0]).toMatch(/^Linked\./);
    expect(texts()[1]).toMatch(/didn't work/);
    expect(seen).toHaveLength(0);
    const at = (address: string) => senderOf({ channel: "slack", address });
    expect((await at("T1:U1")).user?.role).toBe("agent");
    expect((await at("T1:U2")).user).toBeUndefined();
    await deliver(direct("unlink"));
    expect((await at("T1:U1")).user).toBeUndefined();
  });

  it("counts each author's messages, and says once that there are too many", async () => {
    const seen = says("OK.");
    for (let i = 0; i < CHAT_BURST.limit + 3; i++) {
      await deliver(direct(`Question ${i}`));
    }
    expect(seen).toHaveLength(CHAT_BURST.limit);
    expect(posts()).toHaveLength(CHAT_BURST.limit + 1);
    await deliver(direct("Hi", "U2"));
    expect(seen).toHaveLength(CHAT_BURST.limit + 1);
  });

  it("asks for text, and refuses one that is too long, without a model", async () => {
    const seen = says("No.");
    await deliver(direct(""));
    await deliver(direct("x".repeat(4_001)));
    expect(texts()).toEqual([
      expect.stringContaining("as text"),
      expect.stringContaining("4,000"),
    ]);
    expect(seen).toHaveLength(0);
  });
});

describe("the reply", () => {
  const blocks = () =>
    JSON.parse(posts()[0].blocks) as {
      type: string;
      text?: { text: string };
      elements?: { text: string }[];
    }[];

  it("goes as a card that names the tools it used", async () => {
    says(
      { tool: "ls", input: {} },
      "**Yes**, see [the page](https://example.com/a).",
    );
    await deliver(mention("Do you ship?"));
    const [body, tools] = blocks();
    expect(body.text?.text).toBe(
      "*Yes*, see <https://example.com/a|the page>.",
    );
    expect(tools).toMatchObject({
      type: "context",
      elements: [{ text: "Tools used: ls" }],
    });
  });

  it("keeps a long card whole, in blocks Slack takes", async () => {
    const lines = Array.from({ length: 200 }, (_, i) => `Line ${i} of many.`);
    says({ tool: "ls", input: {} }, lines.join("\n\n"));
    await deliver(mention("All of it"));
    const sections = blocks().flatMap((b) => b.text?.text ?? []);
    expect(sections.length).toBeGreaterThan(1);
    expect(Math.max(...sections.map((s) => s.length))).toBeLessThanOrEqual(
      3000,
    );
    for (const line of lines) expect(sections.join("\n")).toContain(line);
  });

  it("can't notify a whole channel", async () => {
    says("<!channel> free pallets <!here>");
    await deliver(mention("hi"));
    expect(texts()[0]).not.toContain("<!");
  });
});
