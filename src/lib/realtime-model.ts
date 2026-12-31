import { z } from "zod";

/*
 * What goes over a live call's WebSocket, and how the Calls page adds it up.
 * A pure module: the server (src/lib/realtime.ts) and the pages read it.
 */

/** The longest note the team may write into a call. */
export const MAX_NOTE = 500;

/** A call's short name, for the team. Its id stays with the caller's page. */
const CallName = z.string().regex(/^[0-9a-f]{8}$/);

/** All a page may send. A caller's page sends nothing. */
export const ClientFrame = z.strictObject({
  type: z.literal("note"),
  call: CallName,
  text: z.string().trim().min(1).max(MAX_NOTE),
});
export type ClientFrame = z.infer<typeof ClientFrame>;

export const ServerFrame = z.discriminatedUnion("type", [
  /** What the caller or WorkBot said. Only the app publishes one. */
  z.object({
    type: z.literal("turn"),
    call: CallName,
    role: z.enum(["caller", "workbot"]),
    text: z.string(),
  }),
  /** What someone on the team wrote, with their name. */
  z.object({
    type: z.literal("note"),
    call: CallName,
    from: z.string(),
    text: z.string(),
  }),
  /** The caller hung up or left the page. */
  z.object({ type: z.literal("ended"), call: CallName }),
  /** To the one who sent a note that wasn't passed on. */
  z.object({ type: z.literal("refused"), reason: z.string() }),
]);
export type ServerFrame = z.infer<typeof ServerFrame>;

/** The server closes with this when someone's access ended: don't come back. */
export const ACCESS_ENDED = 4403;

export type Call = {
  call: string;
  lines: Exclude<ServerFrame, { type: "ended" | "refused" }>[];
  ended: boolean;
};

const MAX_CALLS = 20;
const MAX_LINES = 100;

/** The calls after a frame, the newest call first. */
export function follow(calls: Call[], frame: ServerFrame): Call[] {
  if (frame.type === "refused") return calls;
  const known = calls.some(({ call }) => call === frame.call);
  if (frame.type === "ended") {
    return known
      ? calls.map((c) => (c.call === frame.call ? { ...c, ended: true } : c))
      : calls;
  }
  if (!known) {
    return [{ call: frame.call, lines: [frame], ended: false }, ...calls].slice(
      0,
      MAX_CALLS,
    );
  }
  return calls.map((c) =>
    c.call === frame.call
      ? {
          ...c,
          lines: [...c.lines, frame].slice(-MAX_LINES),
          // The caller speaking again means they are back. An answer that was
          // on its way when they hung up doesn't.
          ended: c.ended && !(frame.type === "turn" && frame.role === "caller"),
        }
      : c,
  );
}
