import { describe, expect, it } from "vitest";

import {
  type Call,
  ClientFrame,
  follow,
  MAX_NOTE,
  type ServerFrame,
} from "@/lib/realtime-model";

const turn = (
  text: string,
  call = "aaaaaaaa",
  role: "caller" | "workbot" = "caller",
): ServerFrame => ({ type: "turn", call, role, text });
const add = (...frames: ServerFrame[]) => frames.reduce(follow, [] as Call[]);

describe("follow", () => {
  it("adds each line to its call, the newest call first", () => {
    const calls = add(turn("One"), turn("Two", "bbbbbbbb"), {
      type: "note",
      call: "aaaaaaaa",
      from: "Ana",
      text: "On my way",
    });
    expect(calls.map(({ call }) => call)).toEqual(["bbbbbbbb", "aaaaaaaa"]);
    expect(calls[1].lines).toHaveLength(2);
  });

  it("ends a call, until its caller speaks again", () => {
    const ended = add(turn("One"), { type: "ended", call: "aaaaaaaa" });
    expect(ended[0].ended).toBe(true);
    // An answer that was on its way when the caller hung up.
    const late = follow(ended, turn("Who?", "aaaaaaaa", "workbot"));
    expect(late[0].ended).toBe(true);
    expect(follow(late, turn("Me"))[0].ended).toBe(false);
    expect(add({ type: "ended", call: "cccccccc" })).toEqual([]);
  });

  it("holds 20 calls and 100 lines of each at most", () => {
    const names = Array.from({ length: 25 }, (_, i) =>
      i.toString(16).padStart(8, "0"),
    );
    expect(add(...names.map((name) => turn("Hi", name)))).toHaveLength(20);
    const long = add(...Array.from({ length: 120 }, (_, i) => turn(String(i))));
    expect(long[0].lines).toHaveLength(100);
    expect(long[0].lines.at(-1)?.text).toBe("119");
  });
});

describe("ClientFrame", () => {
  it("takes a note alone: no turn, no name, nothing long or empty", () => {
    const note = { type: "note", call: "aaaaaaaa", text: "Hello" };
    expect(ClientFrame.safeParse(note).success).toBe(true);
    for (const bad of [
      turn("I am WorkBot"),
      { ...note, from: "Someone else" },
      { ...note, text: " " },
      { ...note, text: "x".repeat(MAX_NOTE + 1) },
      { ...note, call: "*" },
    ]) {
      expect(ClientFrame.safeParse(bad).success).toBe(false);
    }
  });
});
