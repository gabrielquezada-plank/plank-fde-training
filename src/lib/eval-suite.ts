import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { LanguageModel } from "ai";

import {
  answer,
  Golden,
  IntakeCases,
  judge,
  type Eval,
  SOURCES,
  triageScore,
  type Verdict,
} from "@/lib/eval";
import { documents, DOCUMENTS_DIR, documentScore } from "@/lib/eval-documents";
import { evaluate, Expected } from "@/lib/extract-eval";
import { triage } from "@/lib/intake";
import { promptOf, versions } from "@/lib/prompts";
import { PROMPT_NAME, SYSTEM_PROMPT } from "@/lib/system-prompt";
import { type TraceContext, withTrace } from "@/lib/tracing";

/**
 * The evals in one shape, so pnpm eval (on each task's production route)
 * and pnpm routes (on each size) run the same cases. The 4th, the injection
 * attempts, is in eval-security.ts.
 */

/** A case of any task: its id, a kind to group by, and its provenance. */
export type Case = {
  id: string;
  /**
   * chat: the case's kind; extract: the document kind; triage: the team;
   * security: the channel the attempt comes through.
   */
  kind: string;
  source: (typeof SOURCES)[number];
  smoke: boolean;
};

export type Suite = {
  task: Eval;
  cases: Case[];
  /**
   * Scores the picked cases, one after another. The model's calls are
   * traced under `trace`; the judge's under the same caller and the name
   * judge, so they aren't on the bill of the model it judges.
   */
  run(
    picked: Case[],
    model: LanguageModel,
    trace: Pick<TraceContext, "caller" | "name"> &
      Partial<Pick<TraceContext, "prompt">>,
  ): AsyncGenerator<{ case: Case; verdict: Verdict }>;
};

/** How the extraction says that every one of its tries failed. */
export const NO_FIT = "No record fit the schema";

const read = async (file: string) =>
  JSON.parse(await readFile(join(process.cwd(), file), "utf8"));

/** The golden set, answered with a prompt's text and the chat's tools. */
export async function chatSuite(
  prompt: string,
  judgeModel: LanguageModel,
): Promise<Suite> {
  const cases = Golden.parse(await read("content/eval/golden.json"));
  const byId = new Map(cases.map((c) => [c.id, c]));
  return {
    task: "chat",
    cases,
    async *run(picked, model, trace) {
      for (const c of picked) {
        const golden = byId.get(c.id)!;
        const reply = await withTrace(trace, () =>
          answer(golden, prompt, model),
        );
        const verdict = await withTrace(
          { caller: trace.caller, name: "judge" },
          () => judge(golden, reply, judgeModel),
        );
        yield { case: c, verdict };
      }
    },
  };
}

/** The labeled documents, classified then extracted. */
export async function extractSuite(): Promise<Suite> {
  const expected = Expected.parse(
    JSON.parse(await readFile(join(DOCUMENTS_DIR, "expected.json"), "utf8")),
  );
  const cases = Object.entries(expected).map(([id, labels]) => ({
    id,
    kind: labels.kind,
    source: labels.source,
    smoke: labels.smoke,
  }));
  return {
    task: "extract",
    cases,
    async *run(picked, model, trace) {
      const byId = new Map(picked.map((c) => [c.id, c]));
      for await (const { file, labels, source } of documents([
        ...byId.keys(),
      ])) {
        const c = byId.get(file)!;
        // A record that never fits its schema throws after its retries:
        // that is a hard failure of the case. Anything else stops the run.
        const row = await withTrace(trace, () =>
          evaluate(file, source, labels, model),
        ).catch((error: unknown) => {
          if (error instanceof Error && error.message.startsWith(NO_FIT)) {
            return error;
          }
          throw error;
        });
        if (row instanceof Error) {
          yield {
            case: c,
            verdict: { score: 0, reason: `Failed: ${row.message}`, hard: true },
          };
          continue;
        }
        const wrongKind = row.classified !== row.expected;
        const reason = wrongKind
          ? `Classified as ${row.classified}.`
          : row.wrong.length
            ? `Wrong: ${row.wrong.join(", ")}.`
            : `${row.right}/${row.scored} fields right.`;
        yield {
          case: c,
          verdict: {
            score: documentScore(row),
            reason,
            ...(wrongKind && { hard: true }),
          },
        };
      }
    },
  };
}

/** The triage messages, sorted to a team and a priority. */
export async function triageSuite(): Promise<Suite> {
  const intake = IntakeCases.parse(await read("content/eval/intake.json"));
  const byId = new Map(intake.map((c) => [c.id, c]));
  return {
    task: "triage",
    cases: intake.map((c) => ({
      id: c.id,
      kind: c.team,
      source: c.source,
      smoke: c.smoke,
    })),
    async *run(picked, model, trace) {
      for (const c of picked) {
        const expected = byId.get(c.id)!;
        const got = await withTrace(trace, () =>
          triage(expected.message, model),
        );
        yield {
          case: c,
          verdict: {
            score: triageScore(expected, got),
            reason: `${got.team}, ${got.priority} (expected ${expected.team}, ${expected.priority}).`,
          },
        };
      }
    },
  };
}

/** The version asked for, or the live version with the most traffic. */
export async function promptVersion(asked?: { name: string; version: number }) {
  const name = asked?.name ?? PROMPT_NAME;
  if (name === PROMPT_NAME) await promptOf(PROMPT_NAME, "eval", SYSTEM_PROMPT);
  const all = await versions(name);
  const chosen = asked
    ? all.find((v) => v.version === asked.version)
    : [...all].sort((a, b) => b.share - a.share || a.version - b.version)[0];
  if (!chosen) {
    throw new Error(
      `No prompt ${name}@${asked?.version}. Versions: ${all.map((v) => v.version).join(", ") || "none"}.`,
    );
  }
  return { label: `${name}@${chosen.version}`, text: chosen.text };
}
