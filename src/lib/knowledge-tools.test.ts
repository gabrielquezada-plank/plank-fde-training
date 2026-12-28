import { describe, expect, it } from "vitest";

import {
  customerSections,
  GREP_CHARACTERS,
  GREP_PATTERN_LENGTH,
  knowledgeTools,
} from "@/lib/knowledge-tools";
import { actingAs } from "@/lib/fixtures/acting-as";
import { runTool, toolsFor } from "@/lib/tools";

const employee = actingAs("viewer", knowledgeTools(undefined, undefined));
const customer = knowledgeTools(customerSections, undefined);

const call = (tools = employee, name: string, input: unknown) =>
  runTool(tools, name, input);

const REFUND_QUESTION =
  "How much can support refund without escalating, and do I need a photo of the damaged shelving?";

describe("find", () => {
  it("returns the 10 best sections with score, path, title and heading, and the mode", async () => {
    const { result, isError } = await call(employee, "find", {
      query: REFUND_QUESTION,
    });
    expect(isError).toBe(false);
    const [header, ...hits] = result.split("\n");
    expect(header).toBe("Searched by words. 10 sections, best first:");
    expect(hits).toHaveLength(10);
    expect(hits[0]).toMatch(
      /^\d\.\d{3} {2}policies\/customer-refunds#damaged-and-missing-items {2}\(Customer refunds: Damaged and missing items\)$/,
    );
  });

  it("finds only in the customer sections for customers", async () => {
    const { result } = await call(customer, "find", {
      query: "vpn laptop password sick leave",
    });
    const paths = result
      .split("\n")
      .slice(1)
      .map((line) => line.split(/\s+/)[1]);
    expect(paths.every((p) => /^(faq|policies)\//.test(p))).toBe(true);
  });
});

describe("ls", () => {
  it("lists all 5 sections at the root for employees, and only faq and policies for customers", async () => {
    expect((await call(employee, "ls", {})).result).toBe(
      [
        "policies/  (12 documents)",
        "manuals/  (12 documents)",
        "it/  (10 documents)",
        "faq/  (10 documents)",
        "people/  (8 documents)",
      ].join("\n"),
    );
    expect((await call(customer, "ls", { path: "" })).result).toBe(
      "faq/  (10 documents)\npolicies/  (12 documents)",
    );
  });

  it("lists a section's documents, and a document's sections as cat paths", async () => {
    const section = (await call(customer, "ls", { path: "faq" })).result;
    expect(section.split("\n")).toHaveLength(10);
    expect(section).toContain(
      "faq/returns  Returning an item: How to return a Fieldstone Supply item within 30 days and what it costs.",
    );

    const doc = (await call(customer, "ls", { path: "faq/returns/" })).result;
    expect(doc.split("\n")[0]).toBe(
      "Returning an item (owner: Support, updated 2026-09-10)",
    );
    expect(doc).toContain("faq/returns#starting-a-return  Starting a return");
  });

  it("answers a section or document outside the customer sections as not found", async () => {
    for (const path of ["people", "people/sick-leave", "secrets", "faq/nope"]) {
      expect(await call(customer, "ls", { path })).toMatchObject({
        isError: true,
        result: `There is no document at ${path}.`,
      });
    }
    expect((await call(employee, "ls", { path: "people" })).isError).toBe(
      false,
    );
  });
});

describe("cat", () => {
  it("reads one section by path#anchor", async () => {
    const { result } = await call(customer, "cat", {
      path: "policies/customer-refunds#what-agents-can-approve",
    });
    expect(result).toMatch(
      /^Customer refunds \(policies\/customer-refunds, owner: Support, updated .+\)\n## What agents can approve\n\n/,
    );
    expect(result).toContain("$200 per order");
    expect(result).not.toContain("## Damaged and missing items");
  });

  it("accepts the heading's text in place of its anchor", async () => {
    const { result, isError } = await call(customer, "cat", {
      path: "policies/customer-refunds#What agents can approve",
    });
    expect(isError).toBe(false);
    expect(result).toContain("## What agents can approve");
  });

  it("reads a whole document without an anchor", async () => {
    const { result } = await call(employee, "cat", { path: "it/vpn-setup" });
    expect(result).toContain("## Installing the VPN app");
    expect(result).toContain("## The VPN after a system update");
  });

  it("names the document's sections when the anchor is wrong", async () => {
    const { result, isError } = await call(customer, "cat", {
      path: "faq/returns#refunds-in-a-day",
    });
    expect(isError).toBe(true);
    expect(result).toMatch(
      /^faq\/returns has no section "refunds-in-a-day"\. Its sections: .*starting-a-return/,
    );
  });

  it("answers a path outside the customer sections exactly like a wrong one", async () => {
    for (const path of [
      "people/sick-leave",
      "manuals/handling-a-refund-request#introduction",
      "../package",
      "faq/nope",
    ]) {
      expect(await call(customer, "cat", { path })).toMatchObject({
        isError: true,
        result: `There is no document at ${path.split("#")[0]}.`,
      });
    }
  });
});

describe("grep", () => {
  it("returns matching lines with path#anchor and line number", async () => {
    const { result } = await call(customer, "grep", {
      pattern: "\\$200",
      path: "policies/customer-refunds",
    });
    expect(result.split("\n")[0]).toBe(
      "policies/customer-refunds#what-agents-can-approve:5: - Refunds up to $200 per order, to the original payment method",
    );
  });

  it("searches only the customer sections, and refuses a path outside them", async () => {
    const all = (await call(customer, "grep", { pattern: "VPN" })).result;
    expect(
      all.split("\n").every((l) => /^(faq|policies)\/|^\(more/.test(l)),
    ).toBe(true);
    expect(
      await call(customer, "grep", { pattern: "VPN", path: "it" }),
    ).toMatchObject({
      isError: true,
      result: "There is no document at it.",
    });
    expect(
      (await call(employee, "grep", { pattern: "VPN", path: "it" })).isError,
    ).toBe(false);
  });

  it("caps its output and says so", async () => {
    const { result } = await call(employee, "grep", { pattern: "." });
    expect(result.length).toBeLessThan(GREP_CHARACTERS + 200);
    expect(result).toMatch(
      /\(more lines match; showing \d+\. Narrow the pattern or add a path\.\)$/,
    );
  });

  it("refuses a pattern longer than GREP_PATTERN_LENGTH and accepts one of exactly that length", async () => {
    expect(
      await call(employee, "grep", {
        pattern: "a".repeat(GREP_PATTERN_LENGTH + 1),
      }),
    ).toMatchObject({
      isError: true,
      result: expect.stringMatching(/Invalid input/),
    });
    expect(
      (
        await call(employee, "grep", {
          pattern: "a".repeat(GREP_PATTERN_LENGTH),
        })
      ).isError,
    ).toBe(false);
  });

  it("tells the model the pattern's length limit in its description", () => {
    const description = employee.find((t) => t.name === "grep")?.description;
    expect(description).toContain(`at most ${GREP_PATTERN_LENGTH} characters`);
  });

  it("explains a bad pattern and an empty result", async () => {
    expect(await call(employee, "grep", { pattern: "(" })).toMatchObject({
      isError: true,
    });
    expect(
      (await call(employee, "grep", { pattern: "zebra quantum" })).result,
    ).toBe("No lines match zebra quantum.");
  });
});

describe("the tool sets", () => {
  it("scope the same ls: customers see faq and policies, employees all 5 sections", async () => {
    const root = async (tools: ReturnType<typeof toolsFor>) =>
      (await runTool(tools, "ls", {})).result
        .split("\n")
        .map((line) => line.split("/")[0]);
    expect(await root(toolsFor(undefined))).toEqual(["faq", "policies"]);
    expect(
      await root(actingAs("viewer", toolsFor("viewer", undefined))),
    ).toEqual(["policies", "manuals", "it", "faq", "people"]);
  });
});
