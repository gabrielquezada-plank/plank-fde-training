import { InputGuardrailTripwireTriggered, type Model } from "@openai/agents";
import { describe, expect, it, vi } from "vitest";

import {
  onRemit,
  remit,
  researchAgents,
  runOpenAI,
} from "@/lib/frameworks/openai";
import { readTopics } from "@/lib/frameworks/researcher";

/** A model that fails the test if the run ever calls it. */
function untouchable() {
  const getResponse = vi.fn(async () => {
    throw new Error("The model was called.");
  });
  const getStreamedResponse = vi.fn(() => {
    throw new Error("The model was called.");
  });
  return {
    model: { getResponse, getStreamedResponse } as unknown as Model,
    getResponse,
    getStreamedResponse,
  };
}

describe("the remit guardrail", () => {
  it("refuses an off-remit question with no model call", async () => {
    const { model, getResponse, getStreamedResponse } = untouchable();
    await expect(
      runOpenAI({
        topic: {
          id: "france",
          question: "What is the capital of France?",
          sources: ["faq/returns"],
        },
        model,
      }),
    ).rejects.toBeInstanceOf(InputGuardrailTripwireTriggered);
    expect(getResponse).not.toHaveBeenCalled();
    expect(getStreamedResponse).not.toHaveBeenCalled();
  });

  it("holds 20 subjects, and every topic names one", async () => {
    expect(remit).toHaveLength(20);
    for (const topic of await readTopics()) {
      expect(onRemit(topic.question), topic.id).toBe(true);
    }
  });

  it("matches whole words, plural and past forms included", () => {
    expect(onRemit("Two Invoices were Damaged")).toBe(true);
    expect(onRemit("Who reordered the timetable?")).toBe(false);
    expect(onRemit("What is the capital of France?")).toBe(false);
  });
});

describe("the agents", () => {
  it("gives the Researcher search, read and save and a handoff to the Writer, who only writes", () => {
    const { researcher } = researchAgents(untouchable().model);
    expect(researcher.tools.map((t) => t.name)).toEqual([
      "web_search",
      "read_url",
      "save_finding",
    ]);
    expect(researcher.instructions).toContain("transfer to the Writer");
    expect(researcher.inputGuardrails.map((g) => g.name)).toEqual(["remit"]);
    const [writer] = researcher.handoffs as {
      name: string;
      tools: { name: string }[];
      modelSettings: unknown;
    }[];
    expect(writer.name).toBe("Writer");
    expect(writer.tools.map((t) => t.name)).toEqual(["write_report"]);
    expect(writer.modelSettings).toMatchObject({ toolChoice: "write_report" });
  });
});
