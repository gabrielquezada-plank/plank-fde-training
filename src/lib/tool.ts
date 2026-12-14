import type { z } from "zod";

/**
 * A tool the model can call: its name, a description that tells the model when
 * to call it, the schema of its input, and the code that runs it. The provider
 * maps the schema into its API's format.
 */
export type Tool = {
  name: string;
  description: string;
  /** An object schema: the Agent SDK's tool() takes its .shape. */
  input: z.ZodObject;
  run(input: unknown): Promise<string>;
};

/**
 * Defines a tool, typing run's input from the schema. run parses its input
 * first, so the schema's defaults and checks apply to every caller, even one
 * that skips its own validation.
 */
export function tool<Schema extends z.ZodObject>(definition: {
  name: string;
  description: string;
  input: Schema;
  run(input: z.infer<Schema>): Promise<string> | string;
}): Tool {
  return {
    name: definition.name,
    description: definition.description,
    input: definition.input,
    run: async (input) =>
      definition.run(definition.input.parse(input) as z.infer<Schema>),
  };
}
