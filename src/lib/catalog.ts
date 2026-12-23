import { defineCatalog } from "@json-render/core";
import { schema } from "@json-render/react/schema";
import { z } from "zod";

import { PRIORITIES } from "@/lib/request-model";

/*
 * The components a generated page may use: the contract between the model's
 * prompt and the renderer. The model reads each description and props schema,
 * so the descriptions say when to use a component and the props stay narrow.
 * Props are nullable rather than optional, so the model sends every prop, with
 * null where there is nothing.
 */

const tone = z
  .enum(["info", "success", "warning", "danger"])
  .nullable()
  .describe("The colour of the label; null for a plain, neutral one");

const point = z.object({ label: z.string(), value: z.number() });

/**
 * The catalog, for a customer's teams. The server builds it with the teams,
 * so the model's prompt names them and submit_request checks them. The
 * browser's registry never prompts a model, so it builds it without them,
 * and the API checks the team.
 */
export function catalogFor(teams?: readonly { id: string; label: string }[]) {
  const ids = teams?.map((t) => t.id) as [string, ...string[]] | undefined;
  const labels = teams ? `; ${teams.map((t) => t.label).join(", ")}` : "";
  return defineCatalog(schema, {
    components: {
      // Layout
      Page: {
        props: z.object({
          title: z.string(),
          description: z.string().nullable(),
        }),
        slots: ["default"],
        description:
          "The root of every generated page: a title, an optional one-line description, and the sections below. Use exactly one, as the root.",
      },
      Stack: {
        props: z.object({
          direction: z.enum(["vertical", "horizontal"]).nullable(),
          gap: z.enum(["sm", "md", "lg"]).nullable(),
        }),
        slots: ["default"],
        description:
          "Puts its children in a column (the default) or a row. Use it to group a few related elements.",
      },
      Grid: {
        props: z.object({
          columns: z.number().int().min(2).max(4),
        }),
        slots: ["default"],
        description:
          "Lays out its children in 2 to 4 equal columns that stack on a phone. Use it for a row of metrics or side-by-side cards.",
      },
      Card: {
        props: z.object({
          title: z.string().nullable(),
          description: z.string().nullable(),
        }),
        slots: ["default"],
        description:
          "A bordered box with an optional title. Use it to frame one chart, table, list or form.",
      },

      // Text
      Heading: {
        props: z.object({
          text: z.string(),
          level: z.enum(["h2", "h3"]).nullable(),
        }),
        description:
          "A section heading inside a page. The Page already shows the page title, so do not repeat it.",
      },
      Text: {
        props: z.object({
          text: z.string(),
          muted: z.boolean().nullable(),
        }),
        description:
          "A paragraph of plain text. Use muted for secondary notes. Never put numbers here that a Metric should show.",
      },

      // Numbers
      Metric: {
        props: z.object({
          label: z.string(),
          value: z.union([z.string(), z.number()]),
          detail: z.string().nullable(),
        }),
        description:
          'One headline number with its label, such as "Open requests" and 17, or "Spend" and "$1,240". Use a Grid of Metrics for a row of counts.',
      },
      Progress: {
        props: z.object({
          label: z.string(),
          value: z.number().min(0).max(100),
        }),
        description:
          "A bar showing a percentage from 0 to 100, such as the share of requests done.",
      },

      // Labels
      Badge: {
        props: z.object({ text: z.string(), tone }),
        description: `A short label, such as a status or a priority, shown inline. Write a priority, team or status by its label (High, Normal, Low${labels}; Open, In progress, Done) and WorkBot gives it its own color and icon; use tone only for other labels, such as danger for failures.`,
      },
      Alert: {
        props: z.object({
          title: z.string(),
          description: z.string().nullable(),
          tone,
        }),
        description:
          "A notice the reader should see first, such as a warning about overdue requests or the outcome of a submitted form.",
      },

      // Data
      Table: {
        props: z.object({
          columns: z.array(z.object({ key: z.string(), label: z.string() })),
          rows: z.array(
            z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
          ),
          emptyText: z.string().nullable(),
        }),
        description:
          "Rows of records with named columns, such as the latest requests. Each row maps a column key to its value.",
      },
      BarChart: {
        props: z.object({
          data: z.array(point),
          unit: z.string().nullable(),
        }),
        description:
          "Compares counts across categories, such as requests by team or by priority. Prefer it to a PieChart when there are more than 4 categories.",
      },
      LineChart: {
        props: z.object({
          data: z.array(point),
          unit: z.string().nullable(),
        }),
        description:
          "Shows how a number changes over time, such as requests filed per day. The labels are the dates, in order.",
      },
      PieChart: {
        props: z.object({
          data: z.array(point),
        }),
        description:
          "Shows how a whole splits into 2 to 4 parts, such as requests by status.",
      },
      Timeline: {
        props: z.object({
          items: z.array(
            z.object({
              date: z.string(),
              title: z.string(),
              description: z.string().nullable(),
            }),
          ),
        }),
        description:
          "Events in date order, newest first, such as the latest requests and when they were filed.",
      },
      Tabs: {
        props: z.object({
          tabs: z.array(z.object({ value: z.string(), label: z.string() })),
          value: z.string().nullable(),
        }),
        description:
          'Switches between views of the same data. Bind value to state with {"$bindState": "/tab"}, and show each view with a visible condition on that state.',
      },

      // Form
      Form: {
        props: z.object({
          title: z.string().nullable(),
        }),
        slots: ["default"],
        description:
          "Groups the fields of one form and its Button. Bind each field's value to state under /form.",
      },
      Input: {
        props: z.object({
          label: z.string(),
          value: z.string().nullable(),
          placeholder: z.string().nullable(),
        }),
        description:
          'A one-line text field, such as a request title. Bind value with {"$bindState": "/form/title"}.',
      },
      Textarea: {
        props: z.object({
          label: z.string(),
          value: z.string().nullable(),
          placeholder: z.string().nullable(),
        }),
        description:
          'A multi-line text field, such as a request\'s details. Bind value with {"$bindState": "/form/details"}.',
      },
      Select: {
        props: z.object({
          label: z.string(),
          value: z.string().nullable(),
          options: z.array(z.object({ value: z.string(), label: z.string() })),
        }),
        description:
          "A choice from a short list, such as a team or a priority. Bind value to state, and use the exact option values the action expects.",
      },
      Checkbox: {
        props: z.object({
          label: z.string(),
          checked: z.boolean().nullable(),
        }),
        description:
          "A yes-or-no choice, such as a confirmation before submitting. Bind checked to state.",
      },
      Button: {
        props: z.object({
          label: z.string(),
          variant: z.enum(["primary", "secondary"]).nullable(),
        }),
        events: ["press"],
        description:
          'A button that runs an action when pressed, such as {"press": {"action": "submit_request"}}. Use one primary Button per form.',
      },
    },
    actions: {
      submit_request: {
        params: z.object({
          title: z.string(),
          details: z.string(),
          team: ids ? z.enum(ids) : z.string(),
          priority: z.enum(PRIORITIES),
        }),
        description: `Files a work request in WorkBot, as the request form does. Pass the form's values from state, such as {"title": {"$state": "/form/title"}}. ${ids ? `team is one of ${ids.join(", ")}; ` : ""}priority is one of ${PRIORITIES.join(", ")}. The outcome is written to state at /submission as { status: "success" | "error", message }: show it with an Alert whose title is {"$state": "/submission/message"}, visible when {"$state": "/submission/status"}.`,
      },
    },
  });
}
