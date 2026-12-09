import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

import { ANTHROPIC_API_KEY, OPENAI_API_KEY } from "@/lib/env";

/** A model and its published price per million tokens, if it has one. */
export type Model = {
  id: string;
  /** Dollars per million tokens. Missing when no price is published. */
  price?: { input: number; output: number };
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
};

export type Usage = { inputTokens: number; outputTokens: number };

export type Provider = {
  name: string;
  /** The first model is the default. */
  models: Model[];
  /** Streams one reply through onText and resolves with the tokens used. */
  stream(
    completion: Completion,
    onText: (delta: string) => void,
  ): Promise<Usage>;
};

/** Options for tests: a fake fetch and a key, so no request leaves the machine. */
export type ProviderOptions = {
  apiKey?: string;
  fetch?: typeof globalThis.fetch;
};

const DEFAULT_MAX_TOKENS = 16_000;
// The SDK retries 429 and 5xx responses (Anthropic's 529 too) with backoff.
// After the third retry, the error reaches the caller.
const MAX_RETRIES = 3;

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
    // input tokens per request.
    models: [
      { id: "claude-opus-5-5", price: { input: 4, output: 20 } },
      { id: "claude-sonnet-5-5", price: { input: 2, output: 10 } },
      { id: "claude-haiku-5-5", price: { input: 0.1, output: 0.5 } },
    ],
    async stream(completion, onText) {
      const events = await sdk().messages.create({
        model: completion.model,
        max_tokens: completion.maxTokens ?? DEFAULT_MAX_TOKENS,
        ...(completion.system ? { system: completion.system } : {}),
        messages: completion.messages,
        ...(completion.effort
          ? { output_config: { effort: completion.effort } }
          : {}),
        ...(completion.temperature !== undefined
          ? { temperature: completion.temperature }
          : {}),
        stream: true,
      });

      const usage: Usage = { inputTokens: 0, outputTokens: 0 };
      for await (const event of events) {
        if (
          event.type === "content_block_delta" &&
          event.delta.type === "text_delta"
        ) {
          onText(event.delta.text);
        } else if (event.type === "message_start") {
          usage.inputTokens = event.message.usage.input_tokens;
        } else if (event.type === "message_delta") {
          // The final event carries the totals.
          usage.inputTokens = event.usage.input_tokens ?? usage.inputTokens;
          usage.outputTokens = event.usage.output_tokens;
        }
      }
      return usage;
    },
  };
}

export function openai(options: ProviderOptions = {}): Provider {
  let client: OpenAI | undefined;
  const sdk = () =>
    (client ??= new OpenAI({
      apiKey: options.apiKey ?? OPENAI_API_KEY,
      fetch: options.fetch,
      maxRetries: MAX_RETRIES,
    }));

  return {
    name: "openai",
    // No price here: WorkBot has not checked OpenAI's published rates, so the
    // cost report names these models instead of guessing.
    models: [{ id: "gpt-5.4" }, { id: "gpt-5.4-mini" }],
    async stream(completion, onText) {
      const events = await sdk().responses.create({
        model: completion.model,
        ...(completion.system ? { instructions: completion.system } : {}),
        input: completion.messages,
        max_output_tokens: completion.maxTokens ?? DEFAULT_MAX_TOKENS,
        ...(completion.effort
          ? { reasoning: { effort: completion.effort } }
          : {}),
        ...(completion.temperature !== undefined
          ? { temperature: completion.temperature }
          : {}),
        stream: true,
      });

      for await (const event of events) {
        switch (event.type) {
          case "response.output_text.delta":
            onText(event.delta);
            break;
          // The stream ends with one of these three. An incomplete reply was
          // cut off but still reports usage.
          case "response.completed":
          case "response.incomplete": {
            const usage = event.response.usage;
            return {
              inputTokens: usage?.input_tokens ?? 0,
              outputTokens: usage?.output_tokens ?? 0,
            };
          }
          case "response.failed":
            throw new Error(
              event.response.error?.message ??
                "OpenAI reported a failed response.",
            );
        }
      }
      throw new Error("OpenAI's stream ended without a final event.");
    },
  };
}

/** The providers WorkBot knows, by name. */
export const providers: Record<string, () => Provider> = { anthropic, openai };
