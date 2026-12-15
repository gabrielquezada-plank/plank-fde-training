import { describe, expect, it } from "vitest";
import { IDLE, next, type Voice, type VoiceEvent } from "@/lib/voice-model";

const run = (voice: Voice, ...events: VoiceEvent[]) =>
  events.reduce(next, voice);

describe("next", () => {
  it("runs a full turn: listen, think, speak, and listen again", () => {
    const listening = run(IDLE, { type: "start" });
    expect(listening.state).toBe("listening");

    const hearing = next(listening, {
      type: "heard",
      text: "The badge printer",
      final: false,
    });
    expect(hearing).toMatchObject({
      state: "listening",
      interim: "The badge printer",
    });

    const thinking = next(hearing, {
      type: "heard",
      text: "The badge printer is down.",
      final: true,
    });
    expect(thinking).toEqual({
      state: "thinking",
      turns: [{ role: "caller", text: "The badge printer is down." }],
      interim: "",
    });

    const speaking = next(thinking, {
      type: "reply",
      text: "Who is affected?",
    });
    expect(speaking.state).toBe("speaking");
    expect(speaking.turns.at(-1)).toEqual({
      role: "workbot",
      text: "Who is affected?",
    });

    const after = next(speaking, { type: "spoken" });
    expect(after).toEqual({ ...speaking, state: "listening" });
    expect(after.turns).toHaveLength(2);
  });

  it("stops speaking and listens when the caller cuts in", () => {
    const speaking: Voice = {
      state: "speaking",
      turns: [
        { role: "caller", text: "The printer is down." },
        { role: "workbot", text: "Thanks. Who is affected, and since when?" },
      ],
      interim: "",
    };

    const cut = next(speaking, { type: "heard", text: "Wait", final: false });

    expect(cut).toEqual({ ...speaking, state: "listening", interim: "Wait" });
    // A whole sentence spoken over WorkBot becomes the caller's turn.
    expect(
      next(speaking, { type: "heard", text: "Just the dock.", final: true }),
    ).toMatchObject({ state: "thinking", interim: "" });
    // The speaker's late end for the cut-off line changes nothing.
    expect(next(cut, { type: "spoken" })).toBe(cut);
  });

  it("ignores what the current state doesn't accept", () => {
    const heard: VoiceEvent = { type: "heard", text: "Hello", final: true };
    // Words heard while idle or thinking.
    expect(next(IDLE, heard)).toBe(IDLE);
    const thinking = run(IDLE, { type: "start" }, heard);
    expect(next(thinking, { ...heard, text: "Are you there?" })).toBe(thinking);
    expect(next(thinking, { type: "heard", text: "Are", final: false })).toBe(
      thinking,
    );
    // A reply or an end in the wrong state, and a second start.
    const listening = next(IDLE, { type: "start" });
    expect(next(listening, { type: "reply", text: "Late" })).toBe(listening);
    expect(next(listening, { type: "spoken" })).toBe(listening);
    expect(next(listening, { type: "start" })).toBe(listening);
    expect(next(IDLE, { type: "reply", text: "After hang-up" })).toBe(IDLE);
    // Stop keeps the transcript and clears the interim words.
    const hearing = next(listening, {
      type: "heard",
      text: "Hel",
      final: false,
    });
    expect(next(hearing, { type: "stop" })).toEqual({ ...IDLE });
    expect(next(thinking, { type: "stop" })).toEqual({
      ...thinking,
      state: "idle",
    });
    // The next call starts without the last one's turns.
    expect(next(next(thinking, { type: "stop" }), { type: "start" })).toEqual({
      ...IDLE,
      state: "listening",
    });
  });
});
