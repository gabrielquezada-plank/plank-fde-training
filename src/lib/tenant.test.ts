import { afterEach, describe, expect, it, vi } from "vitest";

// One run under CUSTOMER=harbor-dental: the second tenant comes from its file
// alone, with its name, teams, prompt, rules and overridden route together.
// Modules read CUSTOMER when they load, so each test loads them fresh.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("CUSTOMER=harbor-dental", () => {
  it("serves Harbor Dental from its file, with no change to code", async () => {
    vi.stubEnv("CUSTOMER", "harbor-dental");
    vi.stubEnv("ROUTES", "");
    vi.resetModules();

    const { customer, settings } = await import("@/lib/customer");
    const { SYSTEM_PROMPT } = await import("@/lib/system-prompt");
    const { routes } = await import("@/lib/routing");
    const { TEAMS, TEAM_LABELS, RequestInput } = await import("@/lib/requests");
    const { RULES } = await import("@/lib/rules");

    expect(customer.name).toBe("Harbor Dental");
    expect(customer.assistant).toBe("Molly");
    expect(TEAMS).toEqual(["frontdesk", "billing"]);
    expect(TEAM_LABELS.frontdesk).toBe("Front Desk");
    expect(
      RequestInput.safeParse({ title: "A", details: "B", team: "finance" })
        .success,
    ).toBe(false);

    expect(SYSTEM_PROMPT).toContain("You are Molly, the internal assistant");
    expect(SYSTEM_PROMPT).toContain(
      "to the right team: Front Desk or Billing.",
    );
    expect(SYSTEM_PROMPT).not.toMatch(/WorkBot|Fieldstone/);

    expect(routes.chat).toEqual(["anthropic/small", "anthropic/large"]);
    expect(routes.judge).toEqual(["anthropic/small"]);
    expect(settings.pageAgeMinutes).toBe(60);

    const ids = RULES.map((r) => r.id);
    expect(ids).toContain("phone-e164");
    expect(ids).toContain("label-billing");
    expect(ids).not.toContain("label-finance");
  });

  it("serves Fieldstone Supply when CUSTOMER is unset", async () => {
    vi.stubEnv("CUSTOMER", "");
    vi.resetModules();
    const { customer, settings } = await import("@/lib/customer");
    expect(customer.name).toBe("Fieldstone Supply");
    expect(settings.routes.chat).toEqual(["anthropic/small"]);
  });

  it("stops at start on a customer with no file, naming it", async () => {
    vi.stubEnv("CUSTOMER", "nobody-here");
    vi.resetModules();
    await expect(import("@/lib/customer")).rejects.toThrow(
      'CUSTOMER is "nobody-here", but content/customers/nobody-here.json can\'t be read',
    );
  });

  it("stops at start on a CUSTOMER that isn't a file name", async () => {
    vi.stubEnv("CUSTOMER", "../secrets");
    vi.resetModules();
    await expect(import("@/lib/env")).rejects.toThrow(
      "CUSTOMER names a file in content/customers/",
    );
  });
});
