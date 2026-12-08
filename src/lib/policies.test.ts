import { readdir } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";

import {
  getPolicy,
  InvalidPolicyError,
  listPolicies,
  parsePolicies,
  parsePolicy,
  isPolicyFile,
  POLICIES_DIR,
  PolicyFrontMatter,
} from "@/lib/policies";

// cacheLife() only runs inside a Next.js render; outside one it is a no-op here.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const valid = `---
title: Expenses
slug: expenses
summary: "What you can claim back."
updated: 2026-11-02
---

Body text.
`;

describe("the policy files", () => {
  it("are at least 8 Markdown files, including expenses and travel", async () => {
    const files = (await readdir(POLICIES_DIR)).filter(isPolicyFile);
    expect(files.length).toBeGreaterThanOrEqual(8);
    expect(files).toEqual(expect.arrayContaining(["expenses.md", "travel.md"]));
  });

  it("leave out the folder's CLAUDE.md instructions", () => {
    expect(isPolicyFile("CLAUDE.md")).toBe(false);
    expect(isPolicyFile("travel.md")).toBe(true);
  });

  it("each have a title, slug, summary and updated date that pass the schema", async () => {
    const policies = await listPolicies();
    expect(policies.length).toBeGreaterThanOrEqual(8);
    for (const policy of policies) {
      const { body, ...frontMatter } = policy;
      expect(PolicyFrontMatter.safeParse(frontMatter).success).toBe(true);
      expect(body.length).toBeGreaterThan(0);
    }
    expect(new Set(policies.map((p) => p.slug)).size).toBe(policies.length);
  });
});

describe("parsePolicy", () => {
  it("reads the front matter and the body below it", () => {
    expect(parsePolicy(valid, "expenses.md")).toEqual({
      title: "Expenses",
      slug: "expenses",
      summary: "What you can claim back.",
      updated: "2026-11-02",
      body: "Body text.",
    });
  });

  it("names the file and the field when a field is missing", () => {
    const source = valid.replace('summary: "What you can claim back."\n', "");
    expect(() => parsePolicy(source, "expenses.md")).toThrow(
      InvalidPolicyError,
    );
    expect(() => parsePolicy(source, "expenses.md")).toThrow(
      /expenses\.md[\s\S]*summary/,
    );
  });

  it("rejects an updated date that isn't YYYY-MM-DD", () => {
    const source = valid.replace("2026-11-02", "2 November 2026");
    expect(() => parsePolicy(source, "expenses.md")).toThrow(/YYYY-MM-DD/);
  });

  it("rejects a file without front matter", () => {
    expect(() => parsePolicy("Just text.", "expenses.md")).toThrow(
      /expenses\.md[\s\S]*front matter/,
    );
  });

  it("rejects unknown fields", () => {
    const source = valid.replace("---\n\n", "owner: finance\n---\n\n");
    expect(() => parsePolicy(source, "expenses.md")).toThrow(/owner/);
  });

  it("rejects a slug that doesn't match the file name", () => {
    expect(() => parsePolicy(valid, "travel.md")).toThrow(
      /travel\.md[\s\S]*file name/,
    );
  });
});

describe("parsePolicies", () => {
  it("fails with the file name when one file is invalid", () => {
    expect(() =>
      parsePolicies([
        { name: "expenses.md", source: valid },
        { name: "broken.md", source: "---\ntitle: Broken\n---\n" },
      ]),
    ).toThrow(/broken\.md/);
  });
});

describe("getPolicy", () => {
  it("finds a policy by slug and returns undefined for an unknown one", async () => {
    expect((await getPolicy("travel"))?.title).toBe("Travel");
    expect(await getPolicy("no-such-policy")).toBeUndefined();
    expect(await getPolicy("../package")).toBeUndefined();
  });
});
