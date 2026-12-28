import { tool as sdkTool, type ToolSet } from "ai";
import { z } from "zod";

import type { Role } from "@/lib/roles";
import { type Tool } from "@/lib/tool";
import { toolsFor } from "@/lib/tools";

/** Maps registry tools into the AI SDK's shape, keyed by name. */
export function toChatTools(tools: Tool[]): ToolSet {
  return Object.fromEntries(
    tools.map((t) => [
      t.name,
      sdkTool({
        description: t.description,
        inputSchema: t.input,
        execute: (input: unknown) => t.run(input),
      }),
    ]),
  );
}

/** The web chat's tools for a role; the public's without one. */
export const chatToolsFor = (role?: Role): ToolSet =>
  toChatTools(toolsFor(role));

const WithParts = z.looseObject({
  parts: z.array(
    z.looseObject({ type: z.string(), toolName: z.unknown().optional() }),
  ),
});

/**
 * A stored conversation without the calls to tools the caller isn't offered,
 * as after a sign-out or a role change, and without the messages that leaves
 * empty. A malformed message stays, for the validation after this to refuse.
 */
export function withOffered(messages: unknown[], tools: ToolSet): unknown[] {
  return messages.flatMap((message) => {
    const parsed = WithParts.safeParse(message);
    if (!parsed.success) return [message];
    const parts = parsed.data.parts.filter(({ type, toolName }) => {
      if (type === "dynamic-tool") return Object.hasOwn(tools, `${toolName}`);
      return (
        !type.startsWith("tool-") ||
        Object.hasOwn(tools, type.slice("tool-".length))
      );
    });
    if (parts.length === parsed.data.parts.length) return [message];
    return parts.length > 0 ? [{ ...parsed.data, parts }] : [];
  });
}
