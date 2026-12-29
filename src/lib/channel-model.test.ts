import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { unsaved } from "@/lib/channel-model";

const messages = (ids: string): UIMessage[] =>
  [...ids].map((id) => ({ id, role: "user", parts: [] }));

describe("unsaved", () => {
  it.each([
    ["", "ab", "ab"],
    ["ab", "ab", ""],
    ["ab", "abcd", "cd"],
    // Turns taken elsewhere are only in the server's copy.
    ["abxy", "abcd", "cd"],
    // The server dropped a, its oldest: a is not new.
    ["bc", "abcd", "d"],
    ["xy", "ab", "ab"],
  ])("with %j on the server, %j sent leaves %j", (stored, sent, left) => {
    expect(unsaved(messages(stored), messages(sent))).toEqual(messages(left));
  });
});
