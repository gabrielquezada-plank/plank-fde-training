import { describe, expect, it, vi } from "vitest";

import type { Policy } from "@/lib/policies";
import type { Completion, Provider } from "@/lib/providers";
import { research, type ResearchEvents } from "@/lib/research";

const policies: Policy[] = [
  {
    title: "Customer refunds",
    slug: "customer-refunds",
    owner: "Support",
    summary: "What agents can refund.",
    updated: "2026-06-30",
    body: "Refunds up to $200 per order, to the original payment method.",
  },
  {
    title: "Travel booking",
    slug: "travel-booking",
    owner: "Operations",
    summary: "How to book travel.",
    updated: "2026-06-30",
    body: "Book through the portal.",
  },
];

/** Replies by step, recognised from the system prompt, and records calls. */
function scripted(plans: string[], fail?: "extract" | "write") {
  const calls: Completion[] = [];
  const provider: Provider = {
    name: "scripted",
    models: [],
    async stream(completion, events) {
      calls.push(completion);
      const system = completion.system ?? "";
      let reply: string;
      if (system.startsWith("You plan")) {
        reply = plans.shift() ?? "";
      } else if (system.startsWith("Extract")) {
        if (fail === "extract") throw new Error("extract failed");
        const n = system.match(/source \[(\d+)\]/)![1];
        reply = `- Agents refund up to $200 per order [${n}]`;
      } else {
        if (fail === "write") throw new Error("write failed");
        reply = "Agents can refund up to $200 [1].";
      }
      for (const word of reply.split(/(?<= )/)) events.text(word);
      return { inputTokens: 100, outputTokens: 10 };
    },
  };
  return { provider, calls };
}

function recorder() {
  const steps: string[] = [];
  const spent: string[] = [];
  let text = "";
  const on: ResearchEvents = {
    step: (m) => steps.push(m),
    text: (d) => (text += d),
    spend: (model) => spent.push(model),
  };
  return { on, steps, spent, text: () => text };
}

const models = { small: "small-model", large: "large-model" };
const question = "How much can a support agent refund without approval?";

describe("research", () => {
  it("plans, reads, extracts and writes a cited answer", async () => {
    const { provider, calls } = scripted([
      '{"policies":["customer-refunds"],"searches":[]}',
    ]);
    const r = recorder();
    const { answer, sources } = await research(question, provider, r.on, {
      models,
      policies: async () => policies,
      braveKey: "",
    });

    expect(r.steps).toEqual([
      "Planning which sources to read",
      "Reading sources",
      "Extracting facts from 1 source",
      "Writing the answer",
    ]);
    // The small model plans; the large model extracts and writes.
    expect(calls.map((c) => c.model)).toEqual([
      "small-model",
      "large-model",
      "large-model",
    ]);
    expect(r.spent).toEqual(["small-model", "large-model", "large-model"]);
    expect(sources).toEqual([
      expect.objectContaining({
        number: 1,
        title: "Customer refunds",
        location: "/policies/customer-refunds",
      }),
    ]);
    // The writer sees the numbered notes, and the answer cites them.
    expect(calls[2].messages[0].content).toContain(
      "- Agents refund up to $200 per order [1]",
    );
    expect(answer).toBe(
      "Agents can refund up to $200 [1].\n\nSources:\n" +
        "[1] Customer refunds (/policies/customer-refunds)",
    );
    // Only the answer streams to the person asking.
    expect(r.text()).toBe(answer);
  });

  it("retries the plan once with the validation error", async () => {
    const { provider, calls } = scripted([
      "Sure! I will read the refunds policy.",
      '```json\n{"policies":["customer-refunds"],"searches":[]}\n```',
    ]);
    const r = recorder();
    await research(question, provider, r.on, {
      models,
      policies: async () => policies,
      braveKey: "",
    });
    expect(calls[1].model).toBe("small-model");
    expect(calls[1].messages.at(-1)?.content).toMatch(
      /^That plan is not valid: it is not JSON/,
    );
    expect(calls).toHaveLength(4);
  });

  it("throws with the model's text when the retry fails too", async () => {
    const { provider } = scripted([
      '{"policies":["no-such-policy"],"searches":[]}',
      "still not a plan",
    ]);
    await expect(
      research(question, provider, recorder().on, {
        models,
        policies: async () => policies,
        braveKey: "",
      }),
    ).rejects.toThrow(/The plan is not valid .*still not a plan/);
  });

  it("ignores planned searches without a Brave key", async () => {
    const search = vi.fn();
    const { provider } = scripted([
      '{"policies":["customer-refunds"],"searches":["refund law"]}',
    ]);
    const { sources } = await research(question, provider, recorder().on, {
      models,
      policies: async () => policies,
      braveKey: "",
      search,
    });
    expect(search).not.toHaveBeenCalled();
    expect(sources).toHaveLength(1);
  });

  it("numbers web results after the policies, using the snippet when a page fails", async () => {
    const { provider, calls } = scripted([
      '{"policies":["customer-refunds"],"searches":["refund law"]}',
    ]);
    const { sources } = await research(question, provider, recorder().on, {
      models,
      policies: async () => policies,
      braveKey: "key",
      search: async () => [
        {
          title: "Refund law",
          url: "https://example.com/law",
          snippet: "Snippet text.",
        },
      ],
      read: async () => {
        throw new Error("timeout");
      },
    });
    expect(sources[1]).toEqual({
      number: 2,
      title: "Refund law",
      location: "https://example.com/law",
      text: "Snippet text.",
    });
    const extract2 = calls.find((c) => c.system?.includes("source [2]"));
    expect(extract2?.messages[0].content).toContain("Snippet text.");
  });

  it.each(["extract", "write"] as const)(
    "throws when the %s call fails",
    async (step) => {
      const { provider } = scripted(
        ['{"policies":["customer-refunds"],"searches":[]}'],
        step,
      );
      await expect(
        research(question, provider, recorder().on, {
          models,
          policies: async () => policies,
          braveKey: "",
        }),
      ).rejects.toThrow(`${step} failed`);
    },
  );
});
