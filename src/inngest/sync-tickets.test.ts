import { InngestTestEngine } from "@inngest/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { McpConnection } from "@/lib/mcp";

const github = vi.hoisted(() => ({
  enabled: false,
  connect: vi.fn<() => Promise<McpConnection>>(),
}));
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  GITHUB_REPO: "fieldstone/tickets",
}));
vi.mock("@/lib/github", () => ({
  githubEnabled: () => github.enabled,
  githubConnect: github.connect,
}));

const { syncTickets } = await import("@/inngest/sync-tickets");
const { query } = await import("@/lib/db");

const run = () =>
  new InngestTestEngine({ function: syncTickets }).execute({
    events: [{ name: "tickets/sync-requested", data: { by: "test" } }] as never,
  });

beforeEach(async () => {
  github.enabled = false;
  github.connect.mockReset();
  await query("delete from tickets");
  await query("delete from syncs");
});

describe("sync-tickets", () => {
  it("does nothing without a token and a repository", async () => {
    const { result } = await run();

    expect(result).toEqual({ skipped: true });
    expect(github.connect).not.toHaveBeenCalled();
  });

  it("pulls the tickets read-only in one step, and closes the connection", async () => {
    github.enabled = true;
    const close = vi.fn(async () => {});
    github.connect.mockResolvedValue({
      tools: [],
      call: async () =>
        JSON.stringify({
          issues: [
            {
              number: 7,
              title: "Delivery missed its window",
              body: "",
              state: "OPEN",
              assignees: [],
              labels: ["operations"],
              updated_at: "2026-12-22T10:00:00Z",
            },
          ],
          pageInfo: { hasNextPage: false },
        }),
      close,
    });

    const { result, ctx } = await run();

    expect(result).toEqual({ since: null, count: 1 });
    expect(ctx.step.run.mock.calls.map(([id]) => id)).toEqual(["pull"]);
    expect(github.connect).toHaveBeenCalledWith({ readOnly: true });
    expect(close).toHaveBeenCalledOnce();
    const rows = await query("select id, state from tickets");
    expect(rows).toEqual([
      { id: "github#fieldstone/tickets#7", state: "open" },
    ]);
  });
});
