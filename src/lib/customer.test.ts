import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import file from "../../content/customers/fieldstone-supply.json";
import { Customer, customer, teamList } from "@/lib/customer";
import { SYSTEM_PROMPT, systemPromptFor } from "@/lib/system-prompt";

const issues = (input: unknown) => {
  const result = Customer.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.message);
};

describe("the customer configuration", () => {
  it("parses content/customers/fieldstone-supply.json", () => {
    expect(customer.teams.map((t) => t.id)).toEqual([
      "operations",
      "support",
      "finance",
    ]);
  });

  it("rejects a filing rule that names no team", () => {
    const wrong = {
      ...file,
      filing: { ...file.filing, kinds: { ...file.filing.kinds, job: "hr" } },
    };
    expect(issues(wrong)).toEqual([
      '"hr" is no team; the teams are operations, support, finance.',
    ]);
  });

  it("rejects a team named twice", () => {
    const wrong = { ...file, teams: [...file.teams, file.teams[1]] };
    expect(issues(wrong)).toEqual(['The team "support" is named twice.']);
  });

  it("rejects a team id that isn't lowercase letters", () => {
    const wrong = {
      ...file,
      teams: [{ ...file.teams[0], id: "Ops-1" }, ...file.teams.slice(1)],
    };
    expect(issues(wrong)).toContain("A team id is lowercase letters a to z.");
  });

  it("joins names into a phrase", () => {
    expect(teamList(["A"])).toBe("A");
    expect(teamList(["A", "B", "C"])).toBe("A, B or C");
  });
});

describe("systemPromptFor", () => {
  it("keeps today's prompt byte for byte", () => {
    const hash = createHash("sha256").update(SYSTEM_PROMPT).digest("hex");
    expect(hash).toBe(
      "8d13488c23caef3ae27f024824c8ce4af651ad3e730a3a5c9f93f4737deca0f4",
    );
  });

  it("builds the prompt for another customer", () => {
    const other = Customer.parse({
      ...file,
      name: "Harbor Lights",
      assistant: "Beacon",
      departments: ["Billing", "Facilities", "People"],
      directory: ["Billing", "Facilities"],
      incidents: "Facilities",
    });
    const prompt = systemPromptFor(other);
    expect(prompt).toContain("You are Beacon, the internal assistant");
    expect(prompt).toContain("to the right team: Billing or Facilities.");
    expect(prompt).toContain("Send incidents to Facilities,");
    expect(prompt).not.toMatch(/WorkBot|Operations|Finance/);
  });
});

describe("loadCustomer", () => {
  it("names the file and the field when a route is wrong", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const dir = mkdtempSync(path.join(tmpdir(), "customers-"));
    writeFileSync(
      path.join(dir, "bad.json"),
      JSON.stringify({
        ...file,
        settings: { routes: { chat: ["anthropic/xl"] } },
      }),
    );
    const { loadCustomer } = await import("@/lib/customer");
    expect(() => loadCustomer("bad", dir)).toThrow(
      /content\/customers\/bad\.json is invalid:[\s\S]*"anthropic\/xl" is no route[\s\S]*settings\.routes\.chat/,
    );
  });
});
