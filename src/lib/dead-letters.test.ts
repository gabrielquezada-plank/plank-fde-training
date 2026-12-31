import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { InngestTestEngine } from "@inngest/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { inngest } from "@/inngest/client";
import { documentApproval } from "@/inngest/document-approval";
import { CONSUMERS } from "@/inngest/events";
import { functions } from "@/inngest/functions";
import { createUser } from "@/lib/auth";
import { senderOf } from "@/lib/channels";
import { query } from "@/lib/db";
import {
  countLetters,
  keepLetter,
  listLetters,
  sendBack,
  SOURCES,
} from "@/lib/dead-letters";
import { keepInbound } from "@/lib/inbound";
import { getItem, markFailed, receive, updateItem } from "@/lib/inbox";
import { giveUp, listOutbound, queueReply } from "@/lib/outbound";
import { createRequest, listRequests } from "@/lib/requests";

const model = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@/lib/routing", async (original) => ({
  ...(await original<typeof import("@/lib/routing")>()),
  modelFor: () => model.current,
}));
const send = vi.spyOn(inngest, "send");

beforeEach(async () => {
  for (const table of [
    "dead_letters",
    "inbox",
    "inbound",
    "outbound",
    "channels",
    "requests",
    "users",
  ]) {
    await query(`delete from ${table}`);
  }
  send.mockReset().mockResolvedValue({ ids: [] });
});

/** What Inngest hands a failure handler. */
const failure = (data: object, message = "The file is not a valid PDF.") => ({
  event: {
    data: { run_id: crypto.randomUUID(), event: { name: "any", data } },
  },
  error: new Error(message),
});

const ana = () => createUser({ name: "Ana", kind: "person", role: "agent" });

/** A document whose run gave up, with its letter. */
async function failedDocument(uploader: string) {
  const { id } = await receive({
    name: "invoice.pdf",
    mediaType: "application/pdf",
    bytes: new TextEncoder().encode("%PDF-1.7 broken"),
    uploader,
  });
  const failed = failure({ id, uploader });
  await keepLetter("document-approval", failed, uploader);
  await markFailed(id, failed.error.message);
  return { id, letter: failed.event.data.run_id };
}

const PHONE = { channel: "sms", address: "+15105550142" } as const;
/** A message whose run gave up, after `body` was written or before any was. */
async function failedReply(body?: string) {
  await keepInbound({ id: "SM1", ...PHONE, text: "Hi" });
  const sender = await senderOf(PHONE);
  if (body) await queueReply("SM1", PHONE, sender.person, body);
  const failed = failure({ id: "SM1", sender: sender.id }, "Twilio 503");
  await keepLetter("channel-reply", failed, sender.id);
  await giveUp("SM1", failed.error.message);
  return failed.event.data.run_id;
}

describe("the functions", () => {
  it("each has a cap on its steps, 3 retries at most and a letter when it gives up", () => {
    const caps = Object.fromEntries(
      functions.map((fn) => {
        const { id, concurrency, retries, onFailure } = fn.opts;
        expect(onFailure, id).toBeTypeOf("function");
        expect(retries ?? 3).toBe(3);
        return [id, concurrency];
      }),
    );
    // Each event consumer is a source too: its letters are for one event.
    expect([...Object.keys(caps), ...CONSUMERS].sort()).toEqual(
      Object.keys(SOURCES).sort(),
    );
    expect(caps["deliver-events"]).toBe(1);
    expect(caps).toMatchObject({
      "document-approval": [
        { key: "event.data.uploader", limit: 2 },
        { limit: 10 },
      ],
      "channel-reply": [{ key: "event.data.sender", limit: 1 }, { limit: 20 }],
      reminders: 1,
      retention: 1,
    });
  });
});

describe("a rejected document", () => {
  const rejecting = (statusCode: number) =>
    new MockLanguageModelV4({
      doGenerate: async () => {
        throw new APICallError({
          message: "The PDF is malformed",
          url: "https://api.anthropic.com",
          requestBodyValues: {},
          statusCode,
        });
      },
    });
  const run = async () => {
    const { id } = await receive({
      name: "broken.pdf",
      mediaType: "application/pdf",
      bytes: new TextEncoder().encode("%PDF-1.7 broken"),
      uploader: "user:1",
    });
    const { error } = await new InngestTestEngine({
      function: documentApproval,
    }).execute({
      events: [
        { name: "document/received", data: { id, uploader: "user:1" } },
      ] as never,
    });
    return error;
  };

  it("ends its run after one call to the model", async () => {
    const mock = rejecting(400);
    model.current = mock;
    expect(await run()).toMatchObject({
      name: "NonRetriableError",
      message: "The PDF is malformed",
    });
    expect(mock.doGenerateCalls).toHaveLength(1);
  });

  it("is left to Inngest to try again when the provider is overloaded, one call each time", async () => {
    const mock = rejecting(529);
    model.current = mock;
    expect(await run()).not.toMatchObject({ name: "NonRetriableError" });
    expect(mock.doGenerateCalls).toHaveLength(1);
  });
});

describe("a letter", () => {
  it("is kept once, with its owner's name and a redacted error", async () => {
    const user = await ana();
    const failed = failure({ id: "1" }, "Refused: ana@fieldstone.example");
    await keepLetter("document-approval", failed, `user:${user.id}`);
    await keepLetter("document-approval", failed, `user:${user.id}`);
    expect(await listLetters()).toEqual([
      expect.objectContaining({
        owner: "Ana",
        error: "Refused: [email]",
        event: { id: "1" },
        sentAt: null,
      }),
    ]);
  });

  it("shows only the end of a phone's number", async () => {
    await failedReply();
    const [letter] = await listLetters();
    expect(letter.owner).toBe("SMS …0142");
    expect(JSON.stringify(letter)).not.toContain("5105550142");
  });

  it("counts by source and owner until it's sent back", async () => {
    const user = await ana();
    const { letter } = await failedDocument(`user:${user.id}`);
    await failedDocument(`user:${user.id}`);
    await failedReply();
    await keepLetter("sync", failure({ cron: "*/15 * * * *" }));
    expect(await countLetters()).toEqual([
      { source: "document-approval", owner: "Ana", count: 2 },
      { source: "channel-reply", owner: "SMS …0142", count: 1 },
      { source: "sync", owner: "WorkBot", count: 1 },
    ]);
    await sendBack(letter, `user:${user.id}`);
    expect((await countLetters())[0].count).toBe(1);
  });
});

describe("sending back", () => {
  it("runs a document again once, on 2 clicks at the same time", async () => {
    const user = await ana();
    const by = `user:${user.id}`;
    const { id, letter } = await failedDocument(by);

    const answers = await Promise.all([
      sendBack(letter, by),
      sendBack(letter, by),
    ]);

    expect(answers.filter((answer) => answer === undefined)).toHaveLength(1);
    expect(send.mock.calls).toEqual([
      [
        {
          id: `dead-letter:${letter}`,
          name: "document/received",
          data: { id, uploader: by },
        },
      ],
    ]);
    expect(await getItem(id)).toMatchObject({
      status: "received",
      error: null,
    });
    expect((await listLetters())[0]).toMatchObject({ sentBy: "Ana" });
    expect(await sendBack(letter, by)).toBeTruthy();
    expect(send).toHaveBeenCalledOnce();
  });

  it("puts everything back when the engine can't be reached", async () => {
    const { id, letter } = await failedDocument("user:1");
    send.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    await expect(sendBack(letter, "user:1")).rejects.toThrow("ECONNREFUSED");
    expect(await getItem(id)).toMatchObject({
      status: "failed",
      error: "The file is not a valid PDF.",
    });
    expect((await listLetters())[0].sentAt).toBeNull();
    expect(await sendBack(letter, "user:1")).toBeUndefined();
  });

  it("refuses a document that was filed, or whose file was deleted", async () => {
    const filed = await failedDocument("user:1");
    await updateItem(filed.id, { status: "stored" });
    const cleared = await failedDocument("user:1");
    await query("update inbox set bytes = null where id = $1", [cleared.id]);
    expect(await sendBack(filed.letter, "user:1")).toMatch(/already filed/);
    expect(await sendBack(cleared.letter, "user:1")).toMatch(
      /file was deleted/,
    );
    expect(send).not.toHaveBeenCalled();
  });

  it("files no second request for a document whose first run filed one", async () => {
    const { id } = await failedDocument("user:1");
    const request = await createRequest({
      title: "Letter",
      details: "From Bright Labels.",
      team: "finance",
      priority: "normal",
    });
    await updateItem(id, { requestId: request.id });
    const data = {
      from: "Bright Labels",
      to: null,
      date: null,
      subject: null,
      summary: "A price change.",
      fields: [],
      requested: null,
    };
    const { result } = await new InngestTestEngine({
      function: documentApproval,
      steps: [
        { id: "classify", handler: () => "letter" },
        {
          id: "extract",
          handler: () => ({ data, confidence: {}, review: [], path: null }),
        },
      ],
    }).execute({
      events: [
        { name: "document/received", data: { id, uploader: "user:1" } },
      ] as never,
    });
    expect(result).toEqual({ status: "stored", requestId: request.id });
    expect(await listRequests()).toHaveLength(1);
  });

  it("queues a written reply again, and clears the way for one never written", async () => {
    expect(await sendBack(await failedReply("Yes."), "user:1")).toBeUndefined();
    expect(await listOutbound()).toEqual([
      expect.objectContaining({ body: "Yes.", status: "queued", error: null }),
    ]);
    await query("delete from outbound");
    expect(await sendBack(await failedReply(), "user:1")).toBeUndefined();
    expect(await listOutbound()).toEqual([]);
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: "channel/message-received" }),
    );
  });

  it("never repeats a reply that Twilio took", async () => {
    const letter = await failedReply("Yes.");
    await query("update outbound set sid = 'SM9', status = 'accepted'");
    expect(await sendBack(letter, "user:1")).toMatch(/already sent/);
    expect(send).not.toHaveBeenCalled();
  });

  it("starts a scheduled job through its on-demand event", async () => {
    const failed = failure({ cron: "0 4 * * *" });
    await keepLetter("retention", failed);
    await sendBack(failed.event.data.run_id, "user:1");
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ name: "retention/requested", data: {} }),
    );
  });
});
