import { readdir, readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";

import {
  getPolicy,
  InvalidPolicyError,
  listPolicies,
  parsePolicies,
  parsePolicy,
  isPolicyFile,
  isPolicySlug,
  POLICIES_DIR,
  PolicyFrontMatter,
} from "@/lib/policies";

// cacheLife() only runs inside a Next.js render; outside one it is a no-op here.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

// The real file system, wrapped so a test can see whether a file was read.
vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return { ...fs, readdir: vi.fn(fs.readdir), readFile: vi.fn(fs.readFile) };
});

const valid = `---
title: Expenses
slug: expenses
owner: Finance
summary: "What you can claim back."
updated: 2026-11-02
---

Body text.
`;

describe("the policy files", () => {
  it("are at least 8 Markdown files, including expenses and travel", async () => {
    const files = (await readdir(POLICIES_DIR)).filter(isPolicyFile);
    expect(files.length).toBeGreaterThanOrEqual(8);
    expect(files).toEqual(
      expect.arrayContaining(["expense-reimbursement.md", "travel-booking.md"]),
    );
  });

  it("leave out the folder's AGENTS.md and CLAUDE.md instructions", () => {
    expect(isPolicyFile("AGENTS.md")).toBe(false);
    expect(isPolicyFile("CLAUDE.md")).toBe(false);
    expect(isPolicyFile("travel.md")).toBe(true);
  });

  it("each have a title, slug, owner, summary and updated date that pass the schema", async () => {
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
      owner: "Finance",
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

  it("rejects an owner that isn't one of the teams", () => {
    const source = valid.replace("owner: Finance", "owner: Legal");
    expect(() => parsePolicy(source, "expenses.md")).toThrow(
      /expenses\.md[\s\S]*owning team/,
    );
  });

  it("rejects unknown fields", () => {
    const source = valid.replace("---\n\n", "author: finance\n---\n\n");
    expect(() => parsePolicy(source, "expenses.md")).toThrow(/author/);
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
    expect((await getPolicy("travel-booking"))?.title).toBe("Travel booking");
    expect(await getPolicy("no-such-policy")).toBeUndefined();
  });

  it.each(["../package", "..", "travel-booking/../../package", "Travel", ""])(
    "refuses %j, which isn't a slug, before reading any file",
    async (value) => {
      vi.mocked(readdir).mockClear();
      vi.mocked(readFile).mockClear();
      expect(isPolicySlug(value)).toBe(false);
      expect(await getPolicy(value)).toBeUndefined();
      expect(readdir).not.toHaveBeenCalled();
      expect(readFile).not.toHaveBeenCalled();
    },
  );
});
