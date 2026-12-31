import { describe, expect, it } from "vitest";

import defaultsFile from "../../content/defaults.json";
import { Overrides, resolve, Settings } from "@/lib/settings";

const defaults = Settings.parse(defaultsFile);
const issues = (schema: typeof Settings | typeof Overrides, input: unknown) => {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.message);
};

describe("resolve, level by level", () => {
  it("is the defaults when nothing overrides them", () => {
    expect(resolve(defaults, undefined, {})).toEqual(defaults);
    expect(defaults.routes.chat).toEqual(["anthropic/small"]);
    expect(defaults.pageAgeMinutes).toBe(60);
  });

  it("takes a customer's value over the default's, field by field", () => {
    const result = resolve(
      defaults,
      { routes: { chat: ["anthropic/small", "anthropic/large"] } },
      {},
    );
    expect(result.routes.chat).toEqual(["anthropic/small", "anthropic/large"]);
    expect(result.routes.judge).toEqual(defaults.routes.judge);
    expect(result.pageAgeMinutes).toBe(60);

    expect(resolve(defaults, { pageAgeMinutes: 5 }, {}).pageAgeMinutes).toBe(5);
  });

  it("puts a route from ROUTES first among its task's routes, over the customer's", () => {
    const customer = {
      routes: { chat: ["anthropic/small", "anthropic/large"] },
    };
    const result = resolve(defaults, Overrides.parse(customer), {
      ROUTES: "chat=anthropic/large, judge=anthropic/large",
    });
    expect(result.routes.chat).toEqual(["anthropic/large", "anthropic/small"]);
    expect(result.routes.judge).toEqual(["anthropic/large", "anthropic/small"]);
    expect(result.routes.extract).toEqual(defaults.routes.extract);
  });

  it("keeps the other windows when a customer changes one", () => {
    const overrides = Overrides.parse({ retentionDays: { traces: 30 } });
    expect(resolve(defaults, overrides, {}).retentionDays).toEqual({
      traces: 30,
      measurements: 30,
      documentFiles: 30,
      sheets: 30,
      conversations: 30,
      senders: 90,
      messages: 30,
      deadLetters: 30,
      events: 30,
    });
    expect(defaults.retentionDays.traces).toBe(90);
  });

  it.each([{ traces: 0 }, { traces: 1.5 }, { traces: "30" }, { trace: 30 }])(
    "refuses the window %j",
    (retentionDays) => {
      expect(Overrides.safeParse({ retentionDays }).success).toBe(false);
    },
  );

  it.each([[undefined], [""], [" , "]])(
    "treats ROUTES=%j as no override",
    (raw) => {
      expect(resolve(defaults, undefined, { ROUTES: raw })).toEqual(defaults);
    },
  );

  it.each([
    ["chat=anthropic/medium"],
    ["titles=anthropic/small"],
    ["chat"],
    ["chat=anthropic/small=x"],
    ["chat=anthropic/small,chat=anthropic/large"],
  ])("throws on ROUTES=%s, listing the tasks and routes", (raw) => {
    expect(() => resolve(defaults, undefined, { ROUTES: raw })).toThrow(
      /Tasks: chat, generate, research, summarize, extract, triage, read, judge, analyze\. Routes: anthropic\/small, anthropic\/large\./,
    );
  });
});

describe("the schemas, at load", () => {
  it("refuses a bad route or task in a customer's overrides", () => {
    expect(
      issues(Overrides, { routes: { chat: ["anthropic/medium"] } }),
    ).toEqual([
      '"anthropic/medium" is no route; the routes are anthropic/small, anthropic/large.',
    ]);
    expect(
      issues(Overrides, { routes: { titles: ["anthropic/small"] } }),
    ).toEqual([
      '"titles" is no task; the tasks are chat, generate, research, summarize, extract, triage, read, judge, analyze.',
    ]);
    expect(issues(Overrides, { routes: { chat: [] } })).toHaveLength(1);
    expect(issues(Overrides, { colour: "blue" })).toHaveLength(1);
  });

  it("requires every task in the defaults", () => {
    const routes: Partial<typeof defaults.routes> = { ...defaults.routes };
    delete routes.judge;
    expect(issues(Settings, { ...defaults, routes })).toHaveLength(1);
  });
});
