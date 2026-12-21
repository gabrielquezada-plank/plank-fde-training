import { tool as sdkTool, type ToolSet } from "ai";

import { type Tool } from "@/lib/tool";
import { customerTools } from "@/lib/tools";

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

/**
 * The public web chat's tools: the customer set, which reads only the
 * customer sections of the knowledge base, with no notes or web search.
 */
export const chatTools = toChatTools(customerTools());
