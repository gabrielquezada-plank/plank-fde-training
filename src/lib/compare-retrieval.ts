import { generateText, type LanguageModel } from "ai";

import type { Embedder } from "@/lib/embeddings";
import { investigate } from "@/lib/investigate";
import { find, type FindResult } from "@/lib/knowledge";
import { costOf } from "@/lib/providers";

/**
 * Two ways to answer a question over the knowledge base, side by side: the 5
 * best chunks pasted into one call, and the investigation agent exploring
 * with find, ls, cat and grep. Both run on the same model, so the comparison
 * measures retrieval, not model size.
 */

/** One fact an answer must state, and the sections that hold it. */
export type ExpectedFact = {
  /** What the fact is, for the list. */
  fact: string;
  /** Matches the answer when it states the fact. */
  pattern: RegExp;
  /** Section paths that hold the fact; citing any one of them counts. */
  sources: string[];
};

export type Kind = "one section" | "two documents" | "unnamed heading";

export type ComparisonQuestion = {
  question: string;
  kind: Kind;
  facts: ExpectedFact[];
};

/**
 * The 10 questions, with what a correct answer states and cites. Some name
 * their section's words, some need 2 documents, and some hinge on a figure
 * under a heading the question's words don't name.
 */
export const QUESTIONS: ComparisonQuestion[] = [
  {
    question:
      "How much can a support agent refund on one order without the support lead?",
    kind: "one section",
    facts: [
      {
        fact: "$200 per order",
        pattern: /\$200/,
        sources: [
          "policies/customer-refunds#what-agents-can-approve",
          "manuals/handling-a-refund-request#refunds-a-support-agent-can-approve-alone",
        ],
      },
    ],
  },
  {
    question: "How many days of annual leave do employees get?",
    kind: "one section",
    facts: [
      {
        fact: "25 days a year",
        pattern: /\b25\b/,
        sources: ["people/holidays-and-leave#how-much-annual-leave-you-get"],
      },
    ],
  },
  {
    question: "What is the daily limit for meals on an expense claim?",
    kind: "one section",
    facts: [
      {
        fact: "$60 a day",
        pattern: /\$60/,
        sources: ["policies/expense-reimbursement#what-you-can-claim"],
      },
    ],
  },
  {
    question:
      "A customer wants a $250 refund for a damaged order. Who approves it, and how long until the money reaches them?",
    kind: "two documents",
    facts: [
      {
        fact: "the support lead approves it",
        pattern: /support lead/i,
        sources: [
          "policies/customer-refunds#needs-the-support-lead",
          "faq/refund-timing#refunds-over-200",
          "manuals/handling-a-refund-request#refunds-that-need-the-support-lead",
        ],
      },
      {
        fact: "5 to 7 business days",
        pattern: /5\s*(?:to|-|–)\s*7 business days/i,
        sources: ["faq/refund-timing#how-long-a-refund-takes"],
      },
    ],
  },
  {
    question:
      "I need paid software that costs $3,000. Who has to approve it, and how long does IT take to check it?",
    kind: "two documents",
    facts: [
      {
        fact: "the manager and Finance",
        pattern: /manager[\s\S]{0,80}finance|finance[\s\S]{0,80}manager/i,
        sources: [
          "policies/purchasing-approvals#who-approves-a-purchase",
          "it/requesting-software#paid-software",
        ],
      },
      {
        fact: "5 working days",
        pattern: /5 working days/i,
        sources: [
          "it/requesting-software#requesting-software-that-isnt-in-the-catalogue",
        ],
      },
    ],
  },
  {
    question:
      "My laptop with customer data on it was stolen. What does IT do with it, and when is the incident review due?",
    kind: "two documents",
    facts: [
      {
        fact: "IT wipes it if not found within 2 days",
        pattern: /wipe/i,
        sources: ["it/lost-or-stolen-device#what-it-does-with-a-lost-device"],
      },
      {
        fact: "the review within 5 working days",
        pattern: /5 working days/i,
        sources: ["policies/incident-response#afterwards"],
      },
    ],
  },
  {
    question:
      "How many times can I mistype my password before I'm stuck, and for how long?",
    kind: "unnamed heading",
    facts: [
      {
        fact: "5 tries, then 15 minutes",
        pattern: /\b5\b[\s\S]*15 minutes|15 minutes[\s\S]*\b5\b/i,
        sources: ["it/passwords-and-mfa#locked-out-of-your-company-account"],
      },
    ],
  },
  {
    question: "When do salary changes take effect?",
    kind: "unnamed heading",
    facts: [
      {
        fact: "from April",
        pattern: /april/i,
        sources: ["people/performance-reviews#pay-reviews"],
      },
    ],
  },
  {
    question: "How long do we keep chat transcripts with customers?",
    kind: "unnamed heading",
    facts: [
      {
        fact: "2 years after the ticket closes",
        pattern: /\b2 years\b|two years/i,
        sources: [
          "policies/data-retention#how-long-we-keep-it",
          "policies/customer-privacy#how-long-customer-information-is-kept",
        ],
      },
    ],
  },
  {
    question: "How close to my measurements will a cut-to-size shelf be?",
    kind: "unnamed heading",
    facts: [
      {
        fact: "within 2 mm",
        pattern: /\b2\s?mm\b/i,
        sources: [
          "faq/custom-cut-orders#how-accurate-custom-cuts-are",
          "manuals/making-custom-cut-orders#cutting-and-checking-a-custom-cut-order",
        ],
      },
    ],
  },
];

/** How many chunks the single call gets. */
export const TOP_K = 5;

export type Usage = { inputTokens: number; outputTokens: number };

export type Answer = {
  text: string;
  usage: Usage;
  /** Dollars, from the model's price; undefined for a model without one. */
  cost: number | undefined;
  /** Model calls: 1 for top-5, the agent's steps otherwise. */
  calls: number;
};

export type Grade = { correct: boolean; reason: string };

export type Pair = {
  question: ComparisonQuestion;
  mode: FindResult["mode"];
  topFive: Answer & Grade;
  agent: Answer & Grade;
};

export const TOP_FIVE_PROMPT = `You answer an employee's question from the knowledge base sections below, and nothing else.

Answer in one to three sentences, with figures exactly as the sections write them. Then end with a line "Sources:" and the path of every section you used, as given in brackets, such as policies/customer-refunds#what-agents-can-approve. If the sections don't answer the question, say so plainly and don't guess.`;

const modelId = (model: LanguageModel) =>
  typeof model === "string" ? model : model.modelId;

/** Answers from the 5 best chunks, pasted into one call. */
export async function topFiveAnswer(
  question: string,
  model: LanguageModel,
  embedder?: Embedder,
): Promise<Answer & { mode: FindResult["mode"] }> {
  const { mode, hits } = await find(question, embedder, undefined, TOP_K);
  const context = hits
    .map((h) => `[${h.id}] ${h.title}: ${h.heading}\n${h.text}`)
    .join("\n\n");
  const result = await generateText({
    model,
    system: TOP_FIVE_PROMPT,
    prompt: `Sections:\n\n${context}\n\nQuestion: ${question}`,
    maxOutputTokens: 400,
  });
  const usage = {
    inputTokens: result.usage.inputTokens ?? 0,
    outputTokens: result.usage.outputTokens ?? 0,
  };
  return {
    mode,
    text: result.text,
    usage,
    cost: costOf(modelId(model), usage),
    calls: 1,
  };
}

/**
 * Answers with the analyst, who delegates to the knowledge specialist, on
 * the employee knowledge tools.
 */
export async function agentAnswer(
  question: string,
  model: LanguageModel,
): Promise<Answer> {
  // The same model for the analyst and the specialists, and no web search
  // or browser, so both sides read only the knowledge base.
  const result = await investigate(
    question,
    { analyst: model, specialist: model },
    { braveKey: "" },
  );
  const sources = result.findings.map((f) => f.source);
  return {
    // The report, plus the sources its findings name, which are its citations.
    text: sources.length
      ? `${result.report}\n\nFindings' sources: ${[...new Set(sources)].join(", ")}`
      : result.report,
    usage: result.usage,
    cost: result.total,
    calls: result.steps,
  };
}

/**
 * Whether an answer is correct: it states every expected fact and cites a
 * section that holds each one. The reason names the first thing missing.
 */
export function grade(text: string, question: ComparisonQuestion): Grade {
  for (const { fact, pattern, sources } of question.facts) {
    if (!pattern.test(text)) {
      return { correct: false, reason: `doesn't state ${fact}` };
    }
    if (!sources.some((source) => text.includes(source))) {
      return {
        correct: false,
        reason: `states ${fact} but doesn't cite ${sources.join(" or ")}`,
      };
    }
  }
  return { correct: true, reason: "states and cites every fact" };
}

export type CompareEvents = {
  /** After each question, with both answers graded. */
  pair?: (pair: Pair, index: number) => void;
};

/** Runs both approaches on each question, one question at a time. */
export async function compareRetrieval(
  model: LanguageModel,
  options: {
    questions?: ComparisonQuestion[];
    embedder?: Embedder;
    on?: CompareEvents;
  } = {},
): Promise<Pair[]> {
  const pairs: Pair[] = [];
  for (const [index, question] of (options.questions ?? QUESTIONS).entries()) {
    const { mode, ...top } = await topFiveAnswer(
      question.question,
      model,
      options.embedder,
    );
    const agent = await agentAnswer(question.question, model);
    const pair: Pair = {
      question,
      mode,
      topFive: { ...top, ...grade(top.text, question) },
      agent: { ...agent, ...grade(agent.text, question) },
    };
    pairs.push(pair);
    options.on?.pair?.(pair, index);
  }
  return pairs;
}

export type Totals = {
  correct: number;
  tokens: number;
  cost: number;
};

const tokens = (a: Answer) => a.usage.inputTokens + a.usage.outputTokens;

/** Each approach's correct answers, tokens and dollars, summed. */
export function totals(pairs: Pair[]): { topFive: Totals; agent: Totals } {
  const sum = (side: "topFive" | "agent"): Totals => ({
    correct: pairs.filter((p) => p[side].correct).length,
    tokens: pairs.reduce((n, p) => n + tokens(p[side]), 0),
    cost: pairs.reduce((n, p) => n + (p[side].cost ?? 0), 0),
  });
  return { topFive: sum("topFive"), agent: sum("agent") };
}

/** One pair as text, for the terminal. */
const dollars = (cost: number | undefined) =>
  cost === undefined ? "price unknown" : `$${cost.toFixed(4)}`;

export function formatPair(pair: Pair, index: number): string {
  const side = (name: string, a: Answer & Grade) =>
    `${name}: ${a.correct ? "CORRECT" : `WRONG (${a.reason})`}, ${tokens(a)} tokens (${a.usage.inputTokens} in, ${a.usage.outputTokens} out), ${a.calls} call${a.calls === 1 ? "" : "s"}, ${a.cost === undefined ? "price unknown" : `$${a.cost.toFixed(4)}`}\n${a.text.trim()}`;
  return [
    `${index + 1}. ${pair.question.question}  [${pair.question.kind}]`,
    `Expected: ${pair.question.facts.map((f) => f.fact).join("; ")}`,
    side(`Top-${TOP_K} (find by ${pair.mode})`, pair.topFive),
    side("Analyst", pair.agent),
    `Dollars: Top-${TOP_K} ${dollars(pair.topFive.cost)} · Analyst ${dollars(pair.agent.cost)}`,
  ].join("\n\n");
}

/** The totals and the questions one approach got wrong, for the terminal. */
export function formatSummary(pairs: Pair[]): string {
  const t = totals(pairs);
  const line = (name: string, s: Totals) =>
    `${name}: ${s.correct}/${pairs.length} correct, ${s.tokens} tokens, $${s.cost.toFixed(4)}`;
  const wrong = pairs.flatMap((p, i) => [
    ...(p.topFive.correct
      ? []
      : [`- ${i + 1}. Top-${TOP_K} wrong: ${p.topFive.reason}`]),
    ...(p.agent.correct
      ? []
      : [`- ${i + 1}. Analyst wrong: ${p.agent.reason}`]),
  ]);
  const ratio = t.topFive.tokens ? t.agent.tokens / t.topFive.tokens : 0;
  return [
    line(`Top-${TOP_K}`, t.topFive),
    line("Analyst", t.agent),
    `The analyst used ${ratio.toFixed(1)}× the tokens.`,
    wrong.length ? `Wrong answers:\n${wrong.join("\n")}` : "No wrong answers.",
  ].join("\n");
}
