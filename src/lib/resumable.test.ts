import { beforeEach, describe, expect, it, vi } from "vitest";

import * as db from "@/lib/db";
import { followReply, replyUnderWay, startReply } from "@/lib/resumable";

const { query } = db;

const textOf = (stream: ReadableStream<string>) =>
  new Response(stream.pipeThrough(new TextEncoderStream())).text();
const streamOf = (...chunks: string[]) =>
  new ReadableStream<string>({
    start(c) {
      chunks.forEach((chunk) => c.enqueue(chunk));
      c.close();
    },
  });
const part = (reply: string, n: number, body: string | null, seconds: number) =>
  query(
    `insert into reply_parts (reply, n, conversation, person, body, created_at)
     values ($1, $2, 'c1', 'ana', $3, now() - make_interval(secs => $4))`,
    [reply, n, body, seconds],
  );

beforeEach(async () => {
  await query("delete from reply_parts");
});

describe("a reply's copy", () => {
  it("holds everything in order, and tells its end from its silence", async () => {
    const reply = startReply("r1", "c1", "ana");
    await reply.record(streamOf("a", "b", "c"));
    // Written, and not over until its turn is saved.
    expect(await replyUnderWay("ana", "c1")).toEqual({
      reply: "r1",
      conversation: "c1",
    });
    const reading = textOf(followReply("r1"));
    const ending = reply.end();
    expect(await reading).toBe("abc");
    expect(await replyUnderWay("ana", "c1")).toBeUndefined();
    await ending;
    expect(await query("select 1 from reply_parts")).toEqual([]);
  });

  it("gives the newest of 2 replies in one conversation, each kept apart", async () => {
    await part("old", 0, "", 5);
    await part("old", 1, "first", 4);
    await part("new", 0, "", 1);
    await part("new", 1, "second", 1);
    expect((await replyUnderWay("ana", "c1"))?.reply).toBe("new");
    await part("new", 2, null, 0);
    expect(await textOf(followReply("new"))).toBe("second");
    expect((await replyUnderWay("ana", "c1"))?.reply).toBe("old");
  });

  it("gives up on a reply whose server stopped, and says so", async () => {
    await part("r1", 0, "", 30);
    await part("r1", 1, "half", 20);
    expect(await replyUnderWay("ana")).toBeUndefined();
    const text = await textOf(followReply("r1"));
    expect(text).toMatch(/^half.*"type":"error".*cut off/);
  });

  it("clears what such replies left when the next one starts", async () => {
    await part("dead", 0, "", 70);
    await part("dead", 1, "half", 61);
    await part("alive", 0, "", 70);
    await part("alive", 1, "", 1);
    const reply = startReply("next", "c1", "ana");
    await reply.record(streamOf());
    const left = await query(
      "select distinct reply from reply_parts order by 1",
    );
    expect(left.map((row) => row.reply)).toEqual(["alive", "next"]);
  });

  it("lets the reply go on when the copy can't be written", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = vi.spyOn(db, "query").mockRejectedValue(new Error("down"));
    const reply = startReply("r1", "c1", "ana");
    await reply.record(streamOf("a", "b"));
    await reply.end();
    expect(reply.signal.aborted).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
    broken.mockRestore();
    error.mockRestore();
  });
});
