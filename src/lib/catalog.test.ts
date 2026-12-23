import { describe, expect, it } from "vitest";

import { catalogFor } from "@/lib/catalog";
import { customer } from "@/lib/customer";

const catalog = catalogFor(customer.teams);

describe("catalog", () => {
  it("has at least 15 components", () => {
    expect(catalog.componentNames.length).toBeGreaterThanOrEqual(15);
  });

  it("names the main components and the submit_request action in its prompt", () => {
    const prompt = catalog.prompt();

    for (const name of [
      "Page",
      "Grid",
      "Card",
      "Metric",
      "Table",
      "BarChart",
      "Timeline",
      "Form",
      "Input",
      "Select",
      "Button",
      "submit_request",
    ]) {
      expect(prompt).toContain(name);
    }
  });

  it("keeps props narrow: a grid takes 2 to 4 columns, a badge a tone", () => {
    const grid = catalog.data.components.Grid.props;
    expect(grid.safeParse({ columns: 3 }).success).toBe(true);
    expect(grid.safeParse({ columns: 5 }).success).toBe(false);

    const badge = catalog.data.components.Badge.props;
    expect(badge.safeParse({ text: "High", tone: "danger" }).success).toBe(
      true,
    );
    expect(badge.safeParse({ text: "High", tone: "purple" }).success).toBe(
      false,
    );
    expect(badge.safeParse({ text: "Open", tone: null }).success).toBe(true);
    expect(badge.safeParse({ text: "Open", tone: "neutral" }).success).toBe(
      false,
    );
  });

  it("takes a string or a number as a metric's value", () => {
    const metric = catalog.data.components.Metric.props;
    expect(
      metric.safeParse({ label: "Spend", value: "$1,240", detail: null })
        .success,
    ).toBe(true);
    expect(
      metric.safeParse({ label: "Open", value: 17, detail: null }).success,
    ).toBe(true);
  });
});

describe("submit_request", () => {
  it("tells the model where the outcome goes, so the page can show it", () => {
    expect(catalog.prompt()).toContain("/submission/message");
  });
});
