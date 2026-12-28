import { afterEach, describe, expect, it, vi } from "vitest";

import { logError, redact } from "@/lib/redact";

const long = "a1B2c3D4".repeat(4);

describe("redact", () => {
  it.each([
    ["mail dana.cole+x@brightline.example.com now", "mail [email] now"],
    ["call (510) 555-0142.", "call [phone]."],
    ["call 510-555-0142 or +1 510.555.0142", "call [phone] or [phone]"],
    ["call +44 20 7946 0958", "call [phone]"],
    ["card 4242 4242 4242 4242, exp", "card [card], exp"],
    ["card 378282246310005", "card [card]"],
    ["ssn 078-05-1120", "ssn [ssn]"],
    [`Authorization: Bearer ${long}`, "Authorization: Bearer [token]"],
    [`key sk-ant-api03-${long} refused`, "key [key] refused"],
    [`github_pat_${long} ghp_${long} wb_${long}`, "[key] [key] [key]"],
    [
      "postgres://me:hunter2@db.example.com/wb",
      "postgres://[credentials]@db.example.com/wb",
    ],
  ])("%s", (text, expected) => {
    expect(redact(text)).toBe(expected);
  });

  it.each([
    "order 4242424242424241 and invoice 2026-1228-0042-7781",
    "order 5105550142",
    "at 1798459200000 ms, 1,234,567 tokens, $0.0021",
    "request 5f0c2a1e-0000-4000-8000-000000000001",
    "2026-12-28T10:52:35Z claude-haiku-5-5 overloaded",
    "INV-4411, REQ-88 and DOCK-3",
  ])("leaves %s", (text) => {
    expect(redact(text)).toBe(text);
  });

  it("stays fast on a long input that almost matches", () => {
    const started = performance.now();
    for (const text of ["a", "4 ", "1-", "a.", "+1("]) {
      redact(text.repeat(100_000));
    }
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe("logError", () => {
  afterEach(() => vi.restoreAllMocks());

  it("logs the message and cause with labels, and never the request a provider's error carries", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(
      new Error("Bad input: dana@example.com", {
        cause: new Error(`Bearer ${long}`),
      }),
      { requestBodyValues: { prompt: "What Dana wrote" } },
    );
    logError("chat:", error);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("Bad input: [email]");
    expect(logged).toContain("Caused by: Bearer [token]");
    expect(logged).not.toMatch(/dana@|a1B2|What Dana wrote/);
  });
});
