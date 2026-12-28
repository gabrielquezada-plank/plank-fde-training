import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";

import { query } from "@/lib/db";

/*
 * What WorkBot remembers about each visitor between conversations. A small
 * model reads each exchange after the reply and returns lasting facts; the
 * next conversation's instructions carry what is stored. A caller without a
 * visitor id gets no memory: nothing is read or kept for it.
 */

export const MEMORY_KINDS = ["preference", "people", "case"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

/** How the settings page names each kind. */
export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  preference: "Preferences",
  people: "People, teams and systems",
  case: "Cases",
};

export const Fact = z.object({
  kind: z.enum(MEMORY_KINDS),
  text: z.string().trim().min(1).max(300),
});
export type Fact = z.infer<typeof Fact>;

export const Memory = Fact.extend({
  id: z.uuid(),
  createdAt: z.coerce.date(),
});
export type Memory = z.infer<typeof Memory>;

const isId = (id: string) => z.uuid().safeParse(id).success;

/** The visitor's memories, oldest first. */
export async function listMemories(visitor: string): Promise<Memory[]> {
  const rows = await query(
    `select id, kind, text, created_at as "createdAt"
     from memories where visitor = $1
     order by created_at, text`,
    [visitor],
  );
  return rows.map((row) => Memory.parse(row));
}

/**
 * Stores facts for the visitor. A sentence already kept is skipped, through
 * the unique (tenant, visitor, text) constraint. Returns how many were new.
 */
export async function remember(
  visitor: string,
  facts: Fact[],
): Promise<number> {
  let added = 0;
  for (const fact of facts.map((f) => Fact.parse(f))) {
    const rows = await query(
      `insert into memories (visitor, kind, text) values ($1, $2, $3)
       on conflict (tenant, visitor, text) do nothing
       returning id`,
      [visitor, fact.kind, fact.text],
    );
    added += rows.length;
  }
  return added;
}

/**
 * Deletes one of the visitor's memories. Another visitor's memory, or an id
 * that isn't a UUID, deletes nothing. Returns whether one was deleted.
 */
export async function forget(visitor: string, id: string): Promise<boolean> {
  if (!isId(id)) return false;
  const rows = await query(
    "delete from memories where id = $1 and visitor = $2 returning id",
    [id, visitor],
  );
  return rows.length > 0;
}

/** Deletes every memory the visitor has. Returns how many. */
export async function forgetAll(visitor: string): Promise<number> {
  const rows = await query(
    "delete from memories where visitor = $1 returning id",
    [visitor],
  );
  return rows.length;
}

/**
 * How many memories a prompt carries: the most recent ones, so the prompt
 * stays small however long the visitor has used WorkBot.
 */
export const MAX_PROMPT_MEMORIES = 30;

/** The most recent memories a prompt carries, oldest first. */
export const recentMemories = <T>(memories: T[]): T[] =>
  memories.slice(-MAX_PROMPT_MEMORIES);

/**
 * The note for the system prompt, or "" when nothing is kept. It carries the
 * most recent MAX_PROMPT_MEMORIES facts.
 */
export function memoryNote(memories: Pick<Memory, "text">[]): string {
  if (memories.length === 0) return "";
  return [
    "What you remember about the person from earlier conversations. Use it to answer the way they prefer, and don't repeat it back unless they ask:",
    ...recentMemories(memories).map((m) => `- ${m.text}`),
  ].join("\n");
}

const Extracted = z.object({ memories: z.array(Fact).max(3) });

/** One exchange: the person's message and WorkBot's reply. */
export type Exchange = { user: string; assistant: string };

/**
 * Asks the model for up to 3 lasting facts about the person in one exchange.
 * The known facts go in the instructions, so it returns what is new; the
 * unique constraint catches the rest.
 */
export async function extractMemories(
  model: LanguageModel,
  exchange: Exchange,
  known: Pick<Memory, "text">[],
): Promise<Fact[]> {
  const { output } = await generateText({
    model,
    system: [
      "You keep a short memory about the person using WorkBot, a company's workplace assistant.",
      "From the exchange, return up to 3 facts worth remembering in later conversations: their preferences for how WorkBot answers, the people, teams and systems they work with, and the cases they are handling.",
      'Write each fact as one sentence about "the person", such as "The person runs the support team." Skip greetings, one-off questions, anything about WorkBot itself, and anything sensitive such as health, salary or passwords. Return an empty list when nothing is worth keeping.',
      known.length
        ? `Already known (do not return these again):\n${known.map((m) => `- ${m.text}`).join("\n")}`
        : "Nothing is known yet.",
    ].join("\n\n"),
    prompt: `<user>\n${exchange.user}\n</user>\n<assistant>\n${exchange.assistant}\n</assistant>`,
    output: Output.object({ schema: Extracted }),
  });
  return output.memories.slice(0, 3);
}
