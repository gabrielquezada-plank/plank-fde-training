import {
  generateText,
  type LanguageModel,
  type ModelMessage,
  Output,
} from "ai";
import { z } from "zod";

import { intake } from "@/lib/intake";
import type { WorkRequest } from "@/lib/request-model";
import { MAX_LINE, type Turn } from "@/lib/voice-model";

/** How many questions WorkBot asks in a call before it files the request. */
export const MAX_QUESTIONS = 2;

export const VOICE_PROMPT = `You answer WorkBot's phone line. A caller reports a problem at work, and you find out what the team needs to file it as a request: what happened, who or what it affects, and how urgent it is.

Your words are spoken aloud, so write plain spoken sentences: no lists, no markdown, no symbols, and at most ${MAX_LINE} characters. Ask one short question at a time, and at most ${MAX_QUESTIONS} questions in the whole call.

When you know what happened and how urgent it is, set done to true and say a short closing line that sums up what you heard and says you are filing it. Don't name a team or a title: WorkBot adds them after filing. Otherwise set done to false and ask your next question.`;

const Line = z.object({
  say: z
    .string()
    .describe(
      `What WorkBot says next, at most ${MAX_LINE} characters: one question, or the closing line when done.`,
    ),
  done: z
    .boolean()
    .describe(
      "true when you know enough to file the request, false to ask a question.",
    ),
});

export type VoiceReply = { say: string; request?: WorkRequest };

/**
 * Asks the model for WorkBot's next line in a call. When the model knows
 * enough, or has asked its questions, the caller's words go through intake,
 * and the line ends by naming the team and the title the request was filed
 * under, built from the filed request so it's always true.
 */
export async function voiceTurn(
  turns: Turn[],
  model: LanguageModel,
): Promise<VoiceReply> {
  const asked = turns.filter((turn) => turn.role === "workbot").length;
  const mustFile = asked >= MAX_QUESTIONS;
  const messages: ModelMessage[] = turns.map((turn) =>
    turn.role === "caller"
      ? { role: "user", content: turn.text }
      : { role: "assistant", content: turn.text },
  );
  const { output } = await generateText({
    model,
    system: mustFile
      ? `${VOICE_PROMPT}\n\nYou have asked your ${MAX_QUESTIONS} questions, so set done to true now.`
      : VOICE_PROMPT,
    messages,
    output: Output.object({ schema: Line }),
  });

  if (!output.done && !mustFile) {
    return { say: clip(output.say, MAX_LINE) || "Could you tell me more?" };
  }

  const said = turns
    .filter((turn) => turn.role === "caller")
    .map((turn) => turn.text)
    .join("\n");
  const request = await intake(said, model, "voice");
  const filed = `It is with the ${request.team} team as "${request.title}".`;
  // The model's closing line, then the filing, when both fit in a line; the
  // filing alone otherwise (a title can be up to 120 characters), or when
  // the model asked one more question instead of closing.
  const closing = output.say.trim();
  const say =
    closing &&
    !closing.endsWith("?") &&
    closing.length + 1 + filed.length <= MAX_LINE
      ? `${closing} ${filed}`
      : `Thanks, I've filed it. ${filed}`;
  return { say: clip(say, MAX_LINE), request };
}

/** Cuts text to at most max characters, at a word where it can. */
function clip(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  if (max <= 1) return "";
  const cut = trimmed.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
