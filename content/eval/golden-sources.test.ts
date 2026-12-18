import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { Golden } from "@/lib/eval";
import { readSection } from "@/lib/knowledge";

/** A criterion that names the policy its answer must follow. */
const NAMED_POLICY = /per the (.+?) policy|per the (code of conduct)/;

const cases = Golden.parse(
  JSON.parse(await readFile(new URL("./golden.json", import.meta.url), "utf8")),
);
const escalations = cases.filter((c) => c.kind === "escalation");
const titles = (await readSection("policies")).map((p) =>
  p.title.toLowerCase(),
);

describe("escalation cases in the golden set", () => {
  it("has escalation cases to check", () => {
    expect(escalations.length).toBeGreaterThan(0);
  });

  it.each(escalations.map((c) => [c.id, c] as const))(
    "%s names a policy in a criterion, and the policy exists",
    (_id, golden) => {
      const match = golden.criteria
        .map((criterion) => NAMED_POLICY.exec(criterion))
        .find((m) => m !== null);
      expect(
        match,
        `${golden.id} has no criterion that says "per the ... policy"`,
      ).toBeDefined();
      const named = (match![1] ?? match![2]).toLowerCase();
      expect(titles, `no policy titled "${named}"`).toContain(named);
    },
  );
});
