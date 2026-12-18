import { readFileSync } from "node:fs";

import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import { Action, browse, BROWSE_PROMPT, formatStep } from "@/lib/browse";
import type { Browser } from "@/lib/browser-agent";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const START = "https://portal.example/invoices";

/** A browser that records calls and returns a fixed PNG. */
function fakeBrowser(failGoto: string[] = []) {
  const calls: string[] = [];
  let url = "about:blank";
  const browser: Browser = {
    goto: async (address) => {
      calls.push(`goto ${address}`);
      if (failGoto.includes(address)) {
        throw new Error(`blocked: ${address} is outside the allowed sites.`);
      }
      url = address;
    },
    screenshot: async () => {
      calls.push("screenshot");
      return PNG;
    },
    click: async (x, y) => void calls.push(`click ${x},${y}`),
    type: async (text) => void calls.push(`type ${text}`),
    press: async (key) => void calls.push(`press ${key}`),
    scroll: async (dx, dy) => void calls.push(`scroll ${dx},${dy}`),
    wait: async (ms) => void calls.push(`wait ${ms}`),
    url: () => url,
    close: async () => void calls.push("close"),
  };
  return { browser, calls };
}

/** A model that answers each step with the next scripted action. */
function scriptedModel(actions: Action[]) {
  let i = 0;
  return new MockLanguageModelV4({
    modelId: "claude-haiku-5-5",
    doGenerate: async () => {
      const next = actions[Math.min(i++, actions.length - 1)];
      return {
        content: [{ type: "text", text: JSON.stringify({ next }) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: 1500,
            noCache: 1500,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 50, text: 50, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
}

const STATUS = "Paid on 2026-09-10 by ACH, reference FS-88213.";
const FOUR_STEPS: Action[] = [
  { action: "click", x: 300, y: 80, why: "focus the invoice field" },
  { action: "type", text: "INV-4411", why: "enter the invoice number" },
  { action: "click", x: 470, y: 80, why: "press Look up" },
  { action: "done", result: STATUS, why: "the status is on screen" },
];

/** The user message's parts, from one of the model's calls. */
const partsOf = (model: MockLanguageModelV4, call: number) => {
  const user = model.doGenerateCalls[call].prompt.find(
    (m) => m.role === "user",
  );
  return (user?.content ?? []) as Array<{
    type: string;
    text?: string;
    mediaType?: string;
    data?: unknown;
  }>;
};

describe("browse", () => {
  it("runs a 4-step task to done: click, type, click, done", async () => {
    const { browser, calls } = fakeBrowser();
    const model = scriptedModel(FOUR_STEPS);
    const seen: string[] = [];

    const result = await browse(
      "Find INV-4411's status",
      START,
      model,
      browser,
      {
        on: { step: (step, i) => seen.push(formatStep(step, i)) },
      },
    );

    expect(result.outcome).toEqual({ status: "done", result: STATUS });
    expect(result.steps.map((s) => s.action.action)).toEqual([
      "click",
      "type",
      "click",
      "done",
    ]);
    expect(calls).toEqual([
      `goto ${START}`,
      "screenshot",
      "click 300,80",
      "screenshot",
      "type INV-4411",
      "screenshot",
      "click 470,80",
      "screenshot",
    ]);
    expect(seen[0]).toBe("1. click (300, 80): focus the invoice field");
    expect(seen).toHaveLength(4);
    // 4 calls of 1,500 in and 50 out at Haiku's price.
    expect(result.usage).toEqual({ inputTokens: 6000, outputTokens: 200 });
    expect(result.cost).toBeGreaterThan(0);
    // The caller owns the browser.
    expect(calls).not.toContain("close");
  });

  it("sends the task, the address, the history and the screenshot each step", async () => {
    const { browser } = fakeBrowser();
    const model = scriptedModel(FOUR_STEPS);
    await browse("Find INV-4411's status", START, model, browser);

    const [text, image] = partsOf(model, 2);
    expect(text.type).toBe("text");
    expect(text.text).toContain("Task: Find INV-4411's status");
    expect(text.text).toContain(`Current address: ${START}`);
    expect(text.text).toContain("1. click (300, 80): focus the invoice field");
    expect(text.text).toContain('2. type "INV-4411": enter the invoice number');
    expect(image).toMatchObject({ type: "file", mediaType: "image/png" });

    const first = partsOf(model, 0)[0].text;
    expect(first).toContain("(none yet)");
    const system = model.doGenerateCalls[0].prompt.find(
      (m) => m.role === "system",
    );
    expect(system?.content).toBe(BROWSE_PROMPT);
    expect(BROWSE_PROMPT).toContain("1024 by 768");
  });

  it("ends on give_up with the reason", async () => {
    const { browser } = fakeBrowser();
    const model = scriptedModel([
      {
        action: "give_up",
        reason: "The portal asks for a login",
        why: "stuck",
      },
    ]);
    const result = await browse("Find it", START, model, browser);
    expect(result.outcome).toEqual({
      status: "gave_up",
      reason: "The portal asks for a login",
    });
    expect(result.steps).toHaveLength(1);
  });

  it("stops at the step limit", async () => {
    const { browser, calls } = fakeBrowser();
    const model = scriptedModel([
      { action: "scroll", dy: 300, why: "look further down" },
    ]);
    const result = await browse("Find it", START, model, browser, {
      maxSteps: 3,
    });
    expect(result.outcome).toEqual({
      status: "stopped",
      reason: "Stopped after 3 steps",
    });
    expect(result.steps).toHaveLength(3);
    expect(model.doGenerateCalls).toHaveLength(3);
    expect(calls.filter((c) => c.startsWith("scroll"))).toHaveLength(3);
  });

  it("records a failed goto in the history instead of throwing", async () => {
    const { browser } = fakeBrowser(["http://127.0.0.1/admin"]);
    const model = scriptedModel([
      { action: "goto", url: "http://127.0.0.1/admin", why: "try the admin" },
      { action: "give_up", reason: "No way in", why: "blocked" },
    ]);
    const result = await browse("Find it", START, model, browser);

    expect(result.steps[0].outcome).toBe(
      "blocked: http://127.0.0.1/admin is outside the allowed sites.",
    );
    expect(partsOf(model, 1)[0].text).toContain(
      "[blocked: http://127.0.0.1/admin is outside the allowed sites.]",
    );
    expect(result.outcome.status).toBe("gave_up");
  });

  it("gives up without a model call when the start page doesn't load", async () => {
    const { browser } = fakeBrowser([START]);
    const model = scriptedModel(FOUR_STEPS);
    const result = await browse("Find it", START, model, browser);
    expect(result.outcome.status).toBe("gave_up");
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("reports each model call's tokens as it returns", async () => {
    const { browser } = fakeBrowser();
    const spent: unknown[] = [];
    const result = await browse(
      "Find it",
      START,
      scriptedModel(FOUR_STEPS),
      browser,
      { on: { spend: (usage) => spent.push(usage) } },
    );
    expect(spent).toEqual(
      Array(4).fill({ inputTokens: 1500, outputTokens: 50 }),
    );
    expect(result.usage).toEqual({ inputTokens: 6000, outputTokens: 200 });
  });

  it("caps a wait at 5 seconds", async () => {
    const { browser, calls } = fakeBrowser();
    const model = scriptedModel([
      { action: "wait", ms: 60_000, why: "let it load" },
      { action: "done", result: "x", why: "done" },
    ]);
    await browse("Find it", START, model, browser);
    expect(calls).toContain("wait 5000");
  });

  it("ends with a stopped result when a screenshot fails, keeping the steps and usage", async () => {
    const { browser: base } = fakeBrowser();
    let shots = 0;
    const browser: Browser = {
      ...base,
      screenshot: async () => {
        if (shots++ > 0) throw new Error("Target closed");
        return PNG;
      },
    };
    const model = scriptedModel(FOUR_STEPS);
    const result = await browse("Find it", START, model, browser);

    expect(result.outcome).toEqual({
      status: "stopped",
      reason: "Screenshot failed: Target closed",
    });
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].action.action).toBe("click");
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(result.usage).toEqual({ inputTokens: 1500, outputTokens: 50 });
  });

  it("refuses a step limit that isn't a whole number of 1 or more", async () => {
    const { browser } = fakeBrowser();
    for (const maxSteps of [0, -1, 2.5, Number.NaN]) {
      await expect(
        browse("x", START, scriptedModel(FOUR_STEPS), browser, { maxSteps }),
      ).rejects.toThrow(/maxSteps/);
    }
  });
});

describe("the legacy portal fixture", () => {
  const html = readFileSync("src/lib/fixtures/legacy-portal.html", "utf8");

  it("loads nothing from outside itself", () => {
    expect(html).not.toMatch(/\b(src|href)\s*=/i);
    expect(html).not.toMatch(/url\(|@import|fetch\(|XMLHttpRequest/);
  });

  it("holds the status word for word, and decoys", () => {
    expect(html).toContain(`"INV-4411": "${STATUS}"`);
    expect(html).toMatch(/"INV-4410": "Unpaid/);
    expect(html).toMatch(/"INV-4141"/);
  });
});
