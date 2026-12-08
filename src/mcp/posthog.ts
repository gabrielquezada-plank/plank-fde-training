import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

/** Where and how the server calls PostHog's API. */
export type PosthogApi = {
  /** Such as https://us.posthog.com. */
  host: string;
  projectId: string;
  /** fetch with the personal API key already in its Authorization header. */
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
};

/** The most events get-events returns. */
export const MAX_EVENTS = 100;

/** One event as the server returns it, without PostHog's own $ properties. */
export type PosthogEvent = {
  event: string;
  visitor: string;
  timestamp: string;
  properties: Record<string, unknown>;
};

const text = (value: unknown): CallToolResult => ({
  content: [
    {
      type: "text",
      text: typeof value === "string" ? value : JSON.stringify(value, null, 2),
    },
  ],
});

/** A failed call comes back as a result the model can read and retry from. */
const failure = (error: unknown): CallToolResult => ({
  isError: true,
  content: [
    {
      type: "text",
      text: error instanceof Error ? error.message : String(error),
    },
  ],
});

/** Drops PostHog's own properties, such as $geoip_city_name and $lib. */
export function withoutPosthogProperties(
  properties: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(properties).filter(([key]) => !key.startsWith("$")),
  );
}

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const minutes = z
  .number()
  .int()
  .min(1)
  .max(60 * 24 * 7);

/**
 * An MCP server over PostHog's API, for checking which analytics events fired.
 * Filters go into HogQL as placeholder values, never into the query text.
 */
export function posthogServer(api: PosthogApi): McpServer {
  const server = new McpServer({ name: "workbot-posthog", version: "1.0.0" });
  const project = `${api.host}/api/projects/${api.projectId}`;

  /** Calls a path under the project, or an absolute URL on PostHog's host. */
  async function call(path: string, init?: RequestInit): Promise<unknown> {
    const url = path.startsWith("http") ? path : `${project}${path}`;
    // The key goes in every call's header, so never follow a link elsewhere.
    // Compare the resolved URL, so "../" can't step out of the project.
    const resolved = new URL(url);
    const expected = new URL(`${project}/`);
    if (
      resolved.origin !== expected.origin ||
      !resolved.pathname.startsWith(expected.pathname)
    ) {
      throw new Error(`Refusing to call ${url}: it is outside the project.`);
    }
    const response = await api.fetch(url, init);
    const body = (await response.json().catch(() => ({}))) as {
      detail?: string;
    };
    if (!response.ok) {
      throw new Error(
        `PostHog answered ${response.status}: ${body.detail ?? "no detail"}`,
      );
    }
    return body;
  }

  async function hogql(query: string, values: Record<string, unknown>) {
    const body = (await call("/query/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: { kind: "HogQLQuery", query, values } }),
    })) as { columns: string[]; results: unknown[][] };
    return body.results.map((row) =>
      Object.fromEntries(body.columns.map((column, i) => [column, row[i]])),
    );
  }

  async function events(filters: {
    event?: string;
    visitor?: string;
    minutes: number;
    limit: number;
  }): Promise<PosthogEvent[]> {
    const where = ["timestamp >= toDateTime({after})"];
    const values: Record<string, unknown> = {
      after: minutesAgo(filters.minutes),
    };
    if (filters.event) {
      where.push("event = {event}");
      values.event = filters.event;
    }
    if (filters.visitor) {
      where.push("distinct_id = {visitor}");
      values.visitor = filters.visitor;
    }
    const rows = await hogql(
      `select event, distinct_id, timestamp, properties from events where ${where.join(" and ")} order by timestamp desc limit ${filters.limit}`,
      values,
    );
    return rows.map((row) => ({
      event: String(row.event),
      visitor: String(row.distinct_id),
      timestamp: String(row.timestamp),
      properties: withoutPosthogProperties(
        typeof row.properties === "string"
          ? (JSON.parse(row.properties) as Record<string, unknown>)
          : ((row.properties ?? {}) as Record<string, unknown>),
      ),
    }));
  }

  server.registerTool(
    "get-events",
    {
      title: "Get events",
      description: `Lists captured events, newest first, at most ${MAX_EVENTS}. Filter by event name, visitor (the distinct id) and how many minutes back to look. PostHog's own $ properties are left out.`,
      inputSchema: {
        event: z.string().min(1).optional().describe("An event name"),
        visitor: z.string().min(1).optional().describe("A visitor id"),
        minutes: minutes.default(60).describe("How many minutes back to look"),
        limit: z.number().int().min(1).max(MAX_EVENTS).default(MAX_EVENTS),
      },
      annotations: { readOnlyHint: true },
    },
    async (filters) => {
      try {
        const found = await events(filters);
        return text({ count: found.length, events: found });
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerTool(
    "get-event-definitions",
    {
      title: "Get event definitions",
      description:
        "Lists every event name PostHog has seen in this project (up to 1,000), with when it was last seen.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        type Page = {
          next: string | null;
          results: { name: string; last_seen_at: string | null }[];
        };
        // PostHog pages the list; follow its next links, up to 1,000 names.
        const definitions: Page["results"] = [];
        let next: string | null = "/event_definitions/?limit=100";
        for (let page = 0; next && page < 10; page++) {
          const body = (await call(next)) as Page;
          definitions.push(...body.results);
          next = body.next;
        }
        return text(
          definitions
            .filter((definition) => !definition.name.startsWith("$"))
            .map(({ name, last_seen_at }) => ({
              name,
              lastSeenAt: last_seen_at,
            })),
        );
      } catch (error) {
        return failure(error);
      }
    },
  );

  server.registerTool(
    "check-event-fired",
    {
      title: "Check an event fired",
      description:
        "Answers in one sentence whether an event was captured in the last N minutes.",
      inputSchema: {
        event: z.string().min(1).describe("An event name"),
        minutes: minutes.default(10).describe("How many minutes back to look"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ event, minutes }) => {
      try {
        const [row] = await hogql(
          "select count() as count, max(timestamp) as last from events where event = {event} and timestamp >= toDateTime({after})",
          { event, after: minutesAgo(minutes) },
        );
        const count = Number(row?.count ?? 0);
        const window = `in the last ${minutes} minute${minutes === 1 ? "" : "s"}`;
        return text(
          count === 0
            ? `No: ${event} was not captured ${window}.`
            : `Yes: ${event} was captured ${count} time${count === 1 ? "" : "s"} ${window}, most recently at ${String(row.last)}.`,
        );
      } catch (error) {
        return failure(error);
      }
    },
  );

  return server;
}
