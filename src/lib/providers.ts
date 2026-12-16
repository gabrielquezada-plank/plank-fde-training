import Anthropic from "@anthropic-ai/sdk";

import { z } from "zod";

import { claudeCli } from "@/lib/claude-cli";
import { ANTHROPIC_API_KEY } from "@/lib/env";
import { type Tool } from "@/lib/tool";
import { runTool, type ToolCall } from "@/lib/tools";

/** A model and its published price per million tokens, if it has one. */
export type Model = {
  id: string;
  /**
   * Dollars per million tokens. Missing when no price is published. Cache
   * reads and writes are priced on their own when the model's are known.
   */
  price?: {
    input: number;
    output: number;
    cacheRead?: number;
    cacheWrite?: number;
  };
};

export type Message = { role: "user" | "assistant"; content: string };

/** One call's settings. */
export type Completion = {
  model: string;
  system?: string;
  messages: Message[];
  maxTokens?: number;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  temperature?: number;
  /** Tools the model may call during the turn. */
  tools?: Tool[];
};

/** What a turn reports as it happens. */
export type StreamEvents = {
  /** A piece of the reply's text. */
  text(delta: string): void;
  /** A tool call that just ran, with its result. */
  tool?(call: ToolCall): void;
};

export type Usage = { inputTokens: number; outputTokens: number };

export type Provider = {
  name: string;
  /** The first model is the default. */
  models: Model[];
  /**
   * Streams one turn through events and resolves with the tokens used. With
   * tools, it runs the model's tool calls and sends the results back until
   * the model replies with text.
   */
  stream(completion: Completion, events: StreamEvents): Promise<Usage>;
};

/** Options for tests: a fake fetch and a key, so no request leaves the machine. */
export type ProviderOptions = {
  apiKey?: string;
  fetch?: typeof globalThis.fetch;
};

const DEFAULT_MAX_TOKENS = 16_000;
// The SDK retries 429 and 5xx responses, including 529 (overloaded), with backoff.
// After the third retry, the error reaches the caller.
const MAX_RETRIES = 3;
/** The most model calls one turn makes before it stops asking for tools. */
export const MAX_ROUNDS = 8;

export function anthropic(options: ProviderOptions = {}): Provider {
  // Created on first use, so choosing a provider without a key fails at the
  // request, where the error can be shown, not at the switch.
  let client: Anthropic | undefined;
  const sdk = () =>
    (client ??= new Anthropic({
      apiKey: options.apiKey ?? ANTHROPIC_API_KEY,
      fetch: options.fetch,
      maxRetries: MAX_RETRIES,
    }));

  return {
    name: "anthropic",
    // Prices from Anthropic's published rates; Haiku's apply up to 100K
    // input tokens per request. Haiku comes first, so every call that spends
    // API money defaults to the cheapest model; pick another by name. A
    // cache read costs a tenth of the input price on Haiku and a twentieth
    // on Sonnet and Opus, and a cache write 1.25 times it (rates published
    // on 2026-10-25).
    models: [
      {
        id: "claude-haiku-5-5",
        price: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
      },
      {
        id: "claude-sonnet-5-5",
        price: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
      },
      {
        id: "claude-opus-5-5",
        price: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
      },
    ],
    async stream(completion, events) {
      const tools = completion.tools ?? [];
      const messages: Anthropic.MessageParam[] = [...completion.messages];
      const usage: Usage = { inputTokens: 0, outputTokens: 0 };

      for (let round = 0; round < MAX_ROUNDS; round++) {
        const stream = sdk().messages.stream({
          model: completion.model,
          max_tokens: completion.maxTokens ?? DEFAULT_MAX_TOKENS,
          ...(completion.system ? { system: completion.system } : {}),
          messages,
          ...(tools.length > 0 ? { tools: tools.map(toAnthropicTool) } : {}),
          ...(completion.effort
            ? { output_config: { effort: completion.effort } }
            : {}),
          ...(completion.temperature !== undefined
            ? { temperature: completion.temperature }
            : {}),
        });
        for await (const event of stream) {
          if (
            event.type === "content_block_delta" &&
            event.delta.type === "text_delta"
          ) {
            events.text(event.delta.text);
          }
        }
        // Tool input may stream early, but nothing runs before the final
        // message says how the reply ended.
        const message = await stream.finalMessage();
        usage.inputTokens += message.usage.input_tokens;
        usage.outputTokens += message.usage.output_tokens;

        // Any other stop reason ends the turn, including max_tokens cutting
        // a reply inside a tool call: a truncated input must never run.
        if (message.stop_reason !== "tool_use") break;
        // A tool_use stop with no tool call to answer: end rather than send
        // an empty message the API would reject.
        if (!message.content.some((block) => block.type === "tool_use")) {
          break;
        }

        messages.push({ role: "assistant", content: message.content });
        // Several calls in one message: run them in order and send every
        // result back together in one user message.
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const block of message.content) {
          if (block.type !== "tool_use") continue;
          const call = await runTool(tools, block.name, block.input);
          events.tool?.(call);
          results.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: call.result,
            ...(call.isError ? { is_error: true } : {}),
          });
        }
        messages.push({ role: "user", content: results });
      }
      return usage;
    },
  };
}

/** A registry tool in the Messages API's format. */
function toAnthropicTool(tool: Tool): Anthropic.Tool {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: z.toJSONSchema(tool.input) as Anthropic.Tool.InputSchema,
    // Streams the input as the model writes it; the loop still waits for the
    // final message before running anything.
    eager_input_streaming: true,
  };
}

/**
 * The providers WorkBot knows, by name. claude-cli answers through the Claude
 * Code CLI on the subscription, for local testing only.
 */
export const providers: Record<string, () => Provider> = {
  anthropic,
  "claude-cli": () => claudeCli(),
};

/**
 * A model's published price per million tokens, looked up by id in the
 * providers' model lists, or undefined when none is published. The lists are
 * the one place prices live.
 */
export function priceOf(modelId: string): Model["price"] {
  return Object.values(providers)
    .flatMap((provider) => provider().models)
    .find((model) => model.id === modelId && model.price)?.price;
}

/**
 * What tokens cost in dollars at a model's published price, or undefined
 * when the model has none.
 */
export function costOf(modelId: string, usage: Usage): number | undefined {
  const price = priceOf(modelId);
  return price
    ? (usage.inputTokens * price.input + usage.outputTokens * price.output) /
        1_000_000
    : undefined;
}

/** A call's tokens, with its input split by how the cache served it. */
export type CallUsage = {
  /** Input tokens read and written at the full input price. */
  input: number;
  /** Input tokens read from the prompt cache. */
  cacheRead: number;
  /** Input tokens written to the prompt cache. */
  cacheWrite: number;
  output: number;
};

/**
 * What one call cost in dollars, with cached input at its own price, or
 * undefined when the model has no published price. A model without cache
 * prices charges cached tokens at the input price.
 */
export function callCost(
  modelId: string,
  usage: CallUsage,
): number | undefined {
  const price = priceOf(modelId);
  if (!price) return undefined;
  return (
    (usage.input * price.input +
      usage.cacheRead * (price.cacheRead ?? price.input) +
      usage.cacheWrite * (price.cacheWrite ?? price.input) +
      usage.output * price.output) /
    1_000_000
  );
}
