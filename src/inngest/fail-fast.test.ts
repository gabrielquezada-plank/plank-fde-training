import { APICallError, RetryError } from "ai";
import { NonRetriableError } from "inngest";
import { describe, expect, it } from "vitest";

import { failFast } from "@/inngest/fail-fast";

const provider = (statusCode: number, message = "refused") =>
  new APICallError({
    message,
    url: "https://api.anthropic.com/v1/messages",
    requestBodyValues: { document: "secret" },
    statusCode,
  });
const thrown = (error: unknown) =>
  failFast(async () => {
    throw error;
  }).catch((e: unknown) => e);

describe("failFast", () => {
  it("returns what the work returns", async () => {
    expect(await failFast(async () => 4)).toBe(4);
  });

  it("ends the run on an error the provider won't take back, without its request", async () => {
    const error = await thrown(provider(400, "bad PDF from ana@x.example"));
    expect(error).toBeInstanceOf(NonRetriableError);
    expect((error as Error).message).toBe("bad PDF from [email]");
    expect((error as Error).cause).toBeUndefined();
  });

  it("finds that error inside another", async () => {
    const wrapped = new Error("step", { cause: provider(400) });
    const retried = new RetryError({
      message: "gave up",
      reason: "errorNotRetryable",
      errors: [provider(529), provider(400)],
    });
    expect(await thrown(wrapped)).toBeInstanceOf(NonRetriableError);
    expect(await thrown(retried)).toBeInstanceOf(NonRetriableError);
  });

  it.each([
    ["a rate limit", provider(429)],
    ["an overload", provider(529)],
    ["an unknown error", new Error("socket closed")],
  ])("passes %s on, to be tried again", async (_, error) => {
    expect(await thrown(error)).toBe(error);
  });
});
