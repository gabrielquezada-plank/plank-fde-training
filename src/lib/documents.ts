import { generateText, type LanguageModel, Output } from "ai";
import { z } from "zod";

import { KINDS, type Kind } from "@/lib/document-model";
import { content, type Source } from "@/lib/extract";
import type { Usage } from "@/lib/providers";
import type { WebOptions } from "@/lib/tools/web";

/**
 * The first, cheap pass of progressive extraction: name the kind of a
 * document, so the full pass can use that kind's schema.
 */
export const Classification = z.object({
  kind: z
    .enum(KINDS)
    .describe(
      "What the document is. invoice: a bill or a receipt asking for or confirming payment for goods or services, with amounts. email: an email message, with From and To lines or a greeting and sign-off sent by email. letter: a posted letter, or a form filled in by hand or on screen (sign-in sheets, request forms, applications). job: a job posting or vacancy advertising a position.",
    ),
});

export async function classify(
  source: Source,
  model: LanguageModel,
  web: WebOptions = {},
): Promise<{ kind: Kind; usage: Usage }> {
  const result = await generateText({
    model,
    system:
      "You sort incoming documents. Name the kind of the document the user sends, by its form and purpose.",
    messages: [{ role: "user", content: await content(source, web) }],
    output: Output.object({ schema: Classification }),
  });
  return {
    kind: result.output.kind,
    usage: {
      inputTokens: result.usage.inputTokens ?? 0,
      outputTokens: result.usage.outputTokens ?? 0,
    },
  };
}
