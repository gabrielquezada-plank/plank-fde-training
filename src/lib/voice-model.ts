/**
 * The rules of a voice call, apart from any microphone or speaker. A call is
 * 4 states and 5 events, and next() is a pure reducer over them: it touches no
 * browser objects, so the component that owns the recognizer and the
 * synthesizer is the only place with side effects, and the rules are tested
 * on their own.
 */

/** The longest line WorkBot speaks. It's spoken whole, so it stays short. */
export const MAX_LINE = 300;

export type VoiceState = "idle" | "listening" | "thinking" | "speaking";

export type Turn = { role: "caller" | "workbot"; text: string };

/**
 * The call: its state, the turns so far, and interim, the caller's words so
 * far in a sentence the recognizer hasn't finished.
 */
export type Voice = { state: VoiceState; turns: Turn[]; interim: string };

export type VoiceEvent =
  | { type: "start" }
  | { type: "stop" }
  /** The recognizer's latest result; final once the caller finishes a sentence. */
  | { type: "heard"; text: string; final: boolean }
  /** WorkBot's next line, back from the model. */
  | { type: "reply"; text: string }
  /** The speaker finished saying the last line. */
  | { type: "spoken" };

export const IDLE: Voice = { state: "idle", turns: [], interim: "" };

/**
 * Returns the call after the event. An event the current state doesn't accept
 * returns the same object, so React skips the render.
 */
export function next(voice: Voice, event: VoiceEvent): Voice {
  switch (event.type) {
    case "start":
      // A new call starts with no turns: the last call's request is filed.
      return voice.state === "idle" ? { ...IDLE, state: "listening" } : voice;

    case "stop":
      // The turns stay, so the transcript stays on screen until the next call.
      return voice.state === "idle" && voice.interim === ""
        ? voice
        : { ...voice, state: "idle", interim: "" };

    case "heard":
      if (voice.state === "listening") {
        if (!event.final) return { ...voice, interim: event.text };
        return {
          state: "thinking",
          turns: [...voice.turns, { role: "caller", text: event.text }],
          interim: "",
        };
      }
      if (voice.state === "speaking") {
        // The interruption: the caller talks over WorkBot, so the call goes
        // back to listening, which stops the speech, and the words count as
        // heard while listening. Usually they're interim; a final sentence
        // becomes the caller's turn, so it isn't lost.
        return next({ ...voice, state: "listening", interim: "" }, event);
      }
      // Idle: no call. Thinking: the model is already answering what the
      // caller said, and a final transcript now would start a second request
      // in parallel, so words heard then are ignored.
      return voice;

    case "reply":
      // Only an answer the call is waiting for; one that arrives after a
      // stop is dropped.
      return voice.state === "thinking"
        ? {
            ...voice,
            state: "speaking",
            turns: [...voice.turns, { role: "workbot", text: event.text }],
          }
        : voice;

    case "spoken":
      // A late end from a line that was cut off changes nothing.
      return voice.state === "speaking"
        ? { ...voice, state: "listening" }
        : voice;
  }
}
