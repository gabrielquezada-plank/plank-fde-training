import type { UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import {
  compact,
  fitContext,
  sizeOf,
  summaryNote,
  transcriptOf,
} from "@/lib/context";

const text = (
  id: string,
  role: "user" | "assistant",
  body: string,
): UIMessage => ({
  id,
  role,
  parts: [{ type: "text", text: body }],
});
/** A message of about `tokens` tokens. */
const sized = (id: string, role: "user" | "assistant", tokens: number) =>
  text(id, role, "x".repeat(tokens * 4));

const toolReply = (id: string, output: string): UIMessage => ({
  id,
  role: "assistant",
  parts: [
    {
      type: "tool-read_url",
      toolCallId: `call-${id}`,
      state: "output-available",
      input: { url: "https://example.com" },
      output,
    },
    { type: "text", text: "Here is what the page says." },
  ] as UIMessage["parts"],
});

/** A conversation of `turns` question-and-answer pairs, 100 tokens each message. */
const conversation = (turns: number) =>
  Array.from({ length: turns }, (_, i) => [
    sized(`u${i}`, "user", 100),
    sized(`a${i}`, "assistant", 100),
  ]).flat();

const ids = (messages: UIMessage[]) => messages.map((m) => m.id);

describe("sizeOf", () => {
  it("counts a large tool result", () => {
    const small = toolReply("a", "short");
    const large = toolReply("b", "y".repeat(40_000));
    expect(sizeOf(large) - sizeOf(small)).toBeGreaterThan(9_000);
  });
});

describe("fitContext", () => {
  it("returns a history within budget untouched", () => {
    const messages = conversation(3);
    expect(fitContext(messages, 10_000)).toEqual({
      kept: messages,
      dropped: [],
    });
  });

  it("over budget, keeps the first message and the latest, and drops the middle", () => {
    const messages = conversation(10);
    // Room for exactly 7 messages: the first and the newest 6.
    const { kept, dropped } = fitContext(messages, 7 * sizeOf(messages[0]));

    expect(kept[0].id).toBe("u0");
    expect(kept.at(-1)?.id).toBe("a9");
    expect(ids(kept)).toEqual(["u0", "u7", "a7", "u8", "a8", "u9", "a9"]);
    expect(ids(dropped)).toEqual(ids(messages.slice(1, 14)));
    expect([...kept, ...dropped]).toHaveLength(messages.length);
  });

  it("cuts between turns, so the kept part starts with a person's message", () => {
    const messages = conversation(10);
    // Room for the first and 5 recent messages: those would start at a7, an
    // answer, so the kept part starts at u8 instead.
    const { kept } = fitContext(messages, 6 * sizeOf(messages[0]));
    expect(ids(kept)).toEqual(["u0", "u8", "a8", "u9", "a9"]);
  });

  it("counts a large tool result, which pushes older messages out", () => {
    const messages = [
      sized("u0", "user", 50),
      sized("a0", "assistant", 50),
      sized("u1", "user", 50),
      toolReply("a1", "y".repeat(8_000)),
      sized("u2", "user", 50),
      sized("a2", "assistant", 50),
    ];
    const { kept, dropped } = fitContext(messages, 600);
    expect(ids(kept)).toEqual(["u0", "u2", "a2"]);
    expect(ids(dropped)).toEqual(["a0", "u1", "a1"]);
  });

  it("always keeps the newest message, even if it alone is over budget", () => {
    const messages = [
      sized("u0", "user", 10),
      sized("a0", "assistant", 10),
      sized("u1", "user", 5_000),
    ];
    expect(ids(fitContext(messages, 100).kept)).toEqual(["u0", "u1"]);
  });
});

describe("transcriptOf", () => {
  it("names who said what and cuts each tool result to 500 characters", () => {
    const transcript = transcriptOf([
      text("u", "user", "Read the page."),
      toolReply("a", `${"z".repeat(600)}END`),
    ]);
    expect(transcript).toContain("Person: Read the page.");
    expect(transcript).toContain("WorkBot used read_url with");
    expect(transcript).toContain("z".repeat(400));
    expect(transcript).not.toContain("END");
    expect(transcript).toContain("WorkBot: Here is what the page says.");
  });

  it("keeps the newest part of a transcript over its own budget", () => {
    const transcript = transcriptOf([
      text("u0", "user", `OLDEST ${"o".repeat(100_000)}`),
      text("u1", "user", "NEWEST"),
    ]);
    expect(transcript.startsWith("[Earlier messages omitted.]")).toBe(true);
    expect(transcript).toContain("NEWEST");
    expect(transcript).not.toContain("OLDEST");
  });
});

function summaryModel(summary: string) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: summary }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: {
          total: 5,
          noCache: 5,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: 5, text: 5, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}

describe("compact", () => {
  it("within budget, makes no model call", async () => {
    const model = summaryModel("unused");
    const messages = conversation(2);
    expect(await compact(model, messages, 10_000)).toEqual({ messages });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("summarizes only what was dropped", async () => {
    const model = summaryModel("They discussed refunds.");
    const messages = [
      text("u0", "user", "FIRST question"),
      text("a0", "assistant", "MIDDLE answer"),
      text("u1", "user", "MIDDLE question"),
      sized("a1", "assistant", 300),
      text("u2", "user", "NEWEST question"),
    ];

    const result = await compact(model, messages, 50);

    expect(result.summary).toBe("They discussed refunds.");
    expect(ids(result.messages)).toEqual(["u0", "u2"]);
    const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(prompt).toContain("MIDDLE answer");
    expect(prompt).toContain("150 words");
    expect(prompt).not.toContain("FIRST question");
    expect(prompt).not.toContain("NEWEST question");
  });
});

describe("summaryNote", () => {
  it("says the summary is WorkBot's account, not the person's words", () => {
    const note = summaryNote("They discussed refunds.");
    expect(note).toContain(
      "Earlier in this conversation: They discussed refunds.",
    );
    expect(note).toContain("not the person's words");
  });
});
