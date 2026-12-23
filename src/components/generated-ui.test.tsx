import type { Spec } from "@json-render/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { GeneratedUI, registry } from "@/components/generated-ui";
import { catalogFor } from "@/lib/catalog";
import { customer } from "@/lib/customer";

const catalog = catalogFor();
const teams = customer.teams;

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
    const markup = renderToStaticMarkup(
      <GeneratedUI spec={dashboard} teams={teams} />,
    );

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
      renderToStaticMarkup(
        <GeneratedUI spec={partial} loading teams={teams} />,
      ),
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

    const markup = renderToStaticMarkup(
      <GeneratedUI spec={missing} teams={teams} />,
    );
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

    expect(
      renderToStaticMarkup(<GeneratedUI spec={form} teams={teams} />),
    ).toContain('value="New laptop"');
  });

  it("links each form field's label to its control", () => {
    const form: Spec = {
      root: "form",
      elements: {
        form: {
          type: "Form",
          props: { title: "File a request" },
          children: ["title", "details", "team"],
        },
        title: {
          type: "Input",
          props: { label: "Title", value: null, placeholder: null },
          children: [],
        },
        details: {
          type: "Textarea",
          props: { label: "Details", value: null, placeholder: null },
          children: [],
        },
        team: {
          type: "Select",
          props: {
            label: "Team",
            value: null,
            options: [{ value: "support", label: "Support" }],
          },
          children: [],
        },
      },
    };
    const html = renderToStaticMarkup(
      <GeneratedUI spec={form} teams={teams} />,
    );

    for (const [label, tag] of [
      ["Title", "input"],
      ["Details", "textarea"],
      ["Team", "select"],
    ] as const) {
      const id = new RegExp(`<label[^>]*for="([^"]+)"[^>]*>${label}</`).exec(
        html,
      )?.[1];
      expect(id, `${label} label has a for`).toBeTruthy();
      expect(html).toMatch(new RegExp(`<${tag}[^>]*id="${id}"`));
    }
  });
});

describe("charts and tables of requests", () => {
  const page = (elements: Spec["elements"]): Spec => ({
    root: "page",
    elements: {
      page: {
        type: "Page",
        props: { title: "Requests", description: null },
        children: Object.keys(elements),
      },
      ...elements,
    },
  });

  it("colors a priority chart like the priority badges, with each label as its badge", () => {
    const html = renderToStaticMarkup(
      <GeneratedUI
        teams={teams}
        spec={page({
          bars: {
            type: "BarChart",
            props: {
              data: [
                { label: "High", value: 4 },
                { label: "Normal", value: 2 },
                { label: "Low", value: 1 },
              ],
              unit: null,
            },
            children: [],
          },
        })}
      />,
    );
    expect(html).toContain("background:#ef4444");
    expect(html).toContain("background:#f59e0b");
    expect(html).toContain("background:#10b981");
    expect(html).toContain('data-priority="high"');
  });

  it("uses the palette for other labels, as plain text", () => {
    const html = renderToStaticMarkup(
      <GeneratedUI
        teams={teams}
        spec={page({
          pie: {
            type: "PieChart",
            props: { data: [{ label: "Laptops", value: 3 }] },
            children: [],
          },
        })}
      />,
    );
    expect(html).toContain('stroke="#6366f1"');
    expect(html).toContain(">Laptops<");
    expect(html).not.toContain("data-priority");
  });

  it("shows a team or status cell in a table as its badge", () => {
    const html = renderToStaticMarkup(
      <GeneratedUI
        teams={teams}
        spec={page({
          table: {
            type: "Table",
            props: {
              columns: [
                { key: "title", label: "Title" },
                { key: "team", label: "Team" },
                { key: "status", label: "Status" },
              ],
              rows: [{ title: "VPN access", team: "Support", status: "Open" }],
              emptyText: null,
            },
            children: [],
          },
        })}
      />,
    );
    expect(html).toContain('data-team="support"');
    expect(html).toContain('data-status="open"');
    expect(html).toContain(">VPN access<");
  });
});
