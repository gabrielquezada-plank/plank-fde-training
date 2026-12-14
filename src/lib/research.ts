import { z } from "zod";

import { BRAVE_SEARCH_KEY } from "@/lib/env";
import { readPolicies, type Policy } from "@/lib/policies";
import type { Provider, Usage } from "@/lib/providers";
import { readPage, searchWeb } from "@/lib/tools/web";

/** What the chain reports as it runs. */
export type ResearchEvents = {
  /** A stage starts. */
  step(message: string): void;
  /** A piece of the answer. */
  text(delta: string): void;
  /** One model call finished, with the tokens it used. */
  spend(model: string, usage: Usage): void;
};

export type Source = {
  /** The number cited as [n] in every step. */
  number: number;
  title: string;
  /** A policy's /policies/<slug> path or a web page's URL. */
  location: string;
  text: string;
};

export type ResearchOptions = {
  /** The small model plans; the large model extracts and writes. */
  models: { small: string; large: string };
  /** Tests pass fakes; the defaults read content/knowledge/policies and the web. */
  policies?: () => Promise<Policy[]>;
  braveKey?: string;
  search?: typeof searchWeb;
  read?: typeof readPage;
};

const MAX_PICKS = 3;

/**
 * Answers a question in 4 model-backed steps: the small model plans which
 * policies to read and what to search, the sources are read, the large model
 * extracts the relevant facts from each source, then writes the answer with
 * a numbered citation after every fact. Sources keep one number throughout,
 * so [2] means the same document in every step.
 *
 * Without a Brave key it reads policies only and ignores planned searches.
 * A failed extraction or writing call throws.
 */
export async function research(
  question: string,
  provider: Provider,
  on: ResearchEvents,
  options: ResearchOptions,
): Promise<{ answer: string; sources: Source[] }> {
  const policies = await (options.policies ?? readPolicies)();
  const braveKey = options.braveKey ?? BRAVE_SEARCH_KEY;

  on.step("Planning which sources to read");
  const plan = await makePlan(question, policies, provider, on, options);

  on.step("Reading sources");
  const sources: Source[] = [];
  for (const slug of plan.policies) {
    const policy = policies.find((p) => p.slug === slug)!;
    sources.push({
      number: sources.length + 1,
      title: policy.title,
      location: `/policies/${policy.slug}`,
      text: policy.body,
    });
  }
  if (braveKey) {
    const search = options.search ?? searchWeb;
    const read = options.read ?? readPage;
    for (const query of plan.searches) {
      const [top] = await search(query, { key: braveKey, count: 1 });
      if (!top) continue;
      // When the page fails to load, the search snippet stands in for it.
      const text = await read(top.url).then(
        (page) => page.text,
        () => top.snippet,
      );
      sources.push({
        number: sources.length + 1,
        title: top.title,
        location: top.url,
        text,
      });
    }
  }
  if (sources.length === 0) {
    throw new Error("The plan chose no sources to read.");
  }

  on.step(
    `Extracting facts from ${sources.length} source${sources.length === 1 ? "" : "s"}`,
  );
  const notes = await Promise.all(
    sources.map((source) =>
      call(provider, on, {
        model: options.models.large,
        system:
          `Extract the facts from source [${source.number}] that help answer ` +
          `the question, as bullet points. End every bullet with [${source.number}]. ` +
          "Copy figures exactly. If nothing is relevant, reply: No relevant facts.",
        content: `Question: ${question}\n\nSource [${source.number}]: ${source.title}\n\n${source.text}`,
      }),
    ),
  );

  on.step("Writing the answer");
  const answer = await call(
    provider,
    on,
    {
      model: options.models.large,
      system:
        "Answer the question from the notes only. Put the source's number in " +
        "brackets, such as [1], after every fact. If the notes do not answer " +
        "it, say so. Do not list the sources; they are added after your answer.",
      content: `Question: ${question}\n\nNotes:\n${notes.join("\n\n")}`,
    },
    true,
  );
  const list =
    "\n\nSources:\n" +
    sources.map((s) => `[${s.number}] ${s.title} (${s.location})`).join("\n");
  on.text(list);
  return { answer: answer + list, sources };
}

async function makePlan(
  question: string,
  policies: Policy[],
  provider: Provider,
  on: ResearchEvents,
  options: ResearchOptions,
) {
  const slugs = policies.map((p) => p.slug);
  const Plan = z.object({
    policies: z.array(z.enum(slugs as [string, ...string[]])).max(MAX_PICKS),
    searches: z.array(z.string().min(1)).max(MAX_PICKS),
  });
  const system =
    "You plan research for a question about a company. Reply with JSON only, " +
    `shaped {"policies": [slug, ...], "searches": [query, ...]}: up to ${MAX_PICKS} ` +
    `policy slugs from the list, and up to ${MAX_PICKS} web searches (use [] ` +
    "when the policies are enough).\n\nPolicies:\n" +
    policies.map((p) => `- ${p.slug}: ${p.title}. ${p.summary}`).join("\n");

  const messages = [{ role: "user" as const, content: question }];
  let text = await call(provider, on, {
    model: options.models.small,
    system,
    messages,
  });
  let parsed = parsePlan(Plan, text);
  if (!parsed.success) {
    // One retry, with the validation error.
    text = await call(provider, on, {
      model: options.models.small,
      system,
      messages: [
        ...messages,
        { role: "assistant", content: text },
        {
          role: "user",
          content: `That plan is not valid: ${parsed.error}. Reply with the JSON only.`,
        },
      ],
    });
    parsed = parsePlan(Plan, text);
    if (!parsed.success) {
      throw new Error(`The plan is not valid (${parsed.error}): ${text}`);
    }
  }
  return parsed.data;
}

function parsePlan<T>(schema: z.ZodType<T>, text: string) {
  // Models sometimes wrap JSON in a code fence.
  const json = text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "");
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { success: false as const, error: "it is not JSON" };
  }
  const result = schema.safeParse(value);
  return result.success
    ? { success: true as const, data: result.data }
    : { success: false as const, error: z.prettifyError(result.error) };
}

/** One model call; returns its text and reports its spend. */
async function call(
  provider: Provider,
  on: ResearchEvents,
  request: {
    model: string;
    system: string;
    content?: string;
    messages?: { role: "user" | "assistant"; content: string }[];
  },
  stream = false,
): Promise<string> {
  let text = "";
  const usage = await provider.stream(
    {
      model: request.model,
      system: request.system,
      messages: request.messages ?? [
        { role: "user", content: request.content ?? "" },
      ],
      maxTokens: 2_000,
    },
    {
      text: (delta) => {
        text += delta;
        if (stream) on.text(delta);
      },
    },
  );
  on.spend(request.model, usage);
  return text;
}
