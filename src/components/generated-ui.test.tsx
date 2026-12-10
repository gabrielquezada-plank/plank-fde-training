import type { Spec } from "@json-render/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { GeneratedUI, registry } from "@/components/generated-ui";
import { catalog } from "@/lib/catalog";

const dashboard: Spec = {
  root: "page",
  elements: {
    page: {
      type: "Page",
      props: { title: "Operations dashboard", description: "Live requests." },
      children: ["metrics", "chart", "latest"],
    },
    metrics: {
      type: "Grid",
      props: { columns: 2 },
      children: ["open", "spend"],
    },
    open: {
      type: "Metric",
      props: { label: "Open requests", value: 17, detail: null },
      children: [],
    },
    spend: {
      type: "Metric",
      props: { label: "Spend", value: "$1,240", detail: null },
      children: [],
    },
    chart: {
      type: "BarChart",
      props: {
        data: [
          { label: "Operations", value: 9 },
          { label: "Finance", value: 3 },
        ],
        unit: null,
      },
      children: [],
    },
    latest: {
      type: "Table",
      props: {
        columns: [
          { key: "title", label: "Request" },
          { key: "team", label: "Team" },
        ],
        rows: [{ title: "Badge printer out of labels", team: "operations" }],
        emptyText: null,
      },
      children: [],
    },
  },
};

describe("registry", () => {
  it("has a renderer for every catalog component", () => {
    expect(Object.keys(registry).sort()).toEqual(
      [...catalog.componentNames].sort(),
    );
  });
});

describe("GeneratedUI", () => {
  it("draws a dashboard's metrics, chart and table", () => {
    const markup = renderToStaticMarkup(<GeneratedUI spec={dashboard} />);

    expect(markup).toContain("Operations dashboard");
    expect(markup).toContain("Open requests");
    expect(markup).toContain(">17<");
    expect(markup).toContain("$1,240");
    expect(markup).toContain("Operations");
    expect(markup).toContain("Badge printer out of labels");
  });

  it("draws a page that is still streaming, with elements missing", () => {
    const partial: Spec = {
      root: "page",
      elements: {
        page: {
          type: "Page",
          props: { title: "Operations dashboard", description: null },
          children: ["metrics", "not-yet"],
        },
        metrics: { type: "Grid", props: { columns: 3 }, children: [] },
      },
    };

    expect(
      renderToStaticMarkup(<GeneratedUI spec={partial} loading />),
    ).toContain("Operations dashboard");
  });

  it("does not throw on list props that have not arrived yet", () => {
    const missing: Spec = {
      root: "page",
      elements: {
        page: {
          type: "Page",
          props: { title: "Lists", description: null },
          children: [
            "bar",
            "line",
            "pie",
            "table",
            "timeline",
            "tabs",
            "select",
          ],
        },
        bar: { type: "BarChart", props: {}, children: [] },
        line: { type: "LineChart", props: {}, children: [] },
        pie: { type: "PieChart", props: {}, children: [] },
        table: { type: "Table", props: {}, children: [] },
        timeline: { type: "Timeline", props: {}, children: [] },
        tabs: { type: "Tabs", props: {}, children: [] },
        select: { type: "Select", props: { label: "Team" }, children: [] },
      },
    };

    const markup = renderToStaticMarkup(<GeneratedUI spec={missing} />);
    expect(markup).toContain("Lists");
    expect(markup).toContain("Nothing to show.");
  });

  it("reads bound form values from the spec's state", () => {
    const form: Spec = {
      root: "form",
      elements: {
        form: {
          type: "Form",
          props: { title: "File a request" },
          children: ["title"],
        },
        title: {
          type: "Input",
          props: {
            label: "Title",
            value: { $bindState: "/form/title" },
            placeholder: null,
          },
          children: [],
        },
      },
      state: { form: { title: "New laptop" } },
    };

    expect(renderToStaticMarkup(<GeneratedUI spec={form} />)).toContain(
      'value="New laptop"',
    );
  });
});
