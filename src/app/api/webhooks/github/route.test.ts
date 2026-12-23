import { createHmac } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ secret: "test-secret" as string | undefined }));
vi.mock("@/lib/env", async (original) => ({
  ...(await original<typeof import("@/lib/env")>()),
  GITHUB_REPO: "fieldstone/tickets",
  get GITHUB_WEBHOOK_SECRET() {
    return env.secret;
  },
}));

const { POST } = await import("@/app/api/webhooks/github/route");
const { BadRequest, PostResponse, Refused } =
  await import("@/app/api/webhooks/github/types");
const { query } = await import("@/lib/db");

const REPO = "fieldstone/tickets";

/** An issues delivery as GitHub sends it: objects, lower case, html_url. */
const delivery = (action: string, issue: Record<string, unknown> = {}) => ({
  action,
  issue: {
    number: 164,
    title: "Loading dock light out",
    body: "Night crew working in the dark.",
    state: "open",
    labels: [{ id: 7, name: "operations" }],
    assignees: [{ login: "dana" }],
    user: { login: "lee" },
    updated_at: new Date(Date.now() - 2000).toISOString(),
    html_url: `https://github.com/${REPO}/issues/164`,
    ...issue,
  },
  repository: { full_name: REPO },
});

/** A POST signed with the secret, as GitHub would sign it. */
function post(
  body: unknown,
  { event = "issues", secret = "test-secret" } = {},
): Request {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const signature = `sha256=${createHmac("sha256", secret).update(text).digest("hex")}`;
  return new Request("http://localhost/api/webhooks/github", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-github-event": event,
      "x-github-delivery": crypto.randomUUID(),
      "x-hub-signature-256": signature,
    },
    body: text,
  });
}

beforeEach(async () => {
  env.secret = "test-secret";
  await query("delete from tickets");
  await query("delete from contacts");
  await query("delete from sync_log");
});

describe("POST /api/webhooks/github", () => {
  it("replaces the ticket from a good delivery and logs its lag", async () => {
    const response = await POST(post(delivery("edited")));

    expect(response.status).toBe(200);
    expect(PostResponse.parse(await response.json())).toEqual({
      ticket: `github#${REPO}#164`,
      outcome: "stored",
    });
    expect(
      await query("select title, labels, team, assignee from tickets"),
    ).toEqual([
      {
        title: "Loading dock light out",
        labels: ["operations"],
        team: "operations",
        assignee: "dana",
      },
    ]);
    const [log] = await query<{ path: string; lag_seconds: number }>(
      "select path, lag_seconds from sync_log",
    );
    expect(log.path).toBe("webhook");
    expect(log.lag_seconds).toBeGreaterThanOrEqual(1);
    expect(log.lag_seconds).toBeLessThan(60);
  });

  it("reads labels as names as well as objects", async () => {
    const response = await POST(
      post(delivery("labeled", { labels: ["support"], assignees: ["dana"] })),
    );

    expect(response.status).toBe(200);
    expect(await query("select labels, team from tickets")).toEqual([
      { labels: ["support"], team: "operations" },
    ]);
  });

  it("keeps the newer row when a delivery comes late, and takes a repeat once", async () => {
    const now = new Date().toISOString();
    await POST(post(delivery("edited", { title: "New", updated_at: now })));

    const late = await POST(
      post(
        delivery("edited", {
          title: "Old",
          updated_at: "2026-01-01T00:00:00Z",
        }),
      ),
    );
    const repeat = await POST(
      post(delivery("edited", { title: "New", updated_at: now })),
    );

    expect(PostResponse.parse(await late.json()).outcome).toBe("older");
    expect(PostResponse.parse(await repeat.json()).outcome).toBe("stored");
    expect(await query("select title from tickets")).toEqual([
      { title: "New" },
    ]);
  });

  it("drops the row of a deleted issue", async () => {
    await POST(post(delivery("opened")));

    const response = await POST(post(delivery("deleted")));

    expect(PostResponse.parse(await response.json())).toEqual({
      ticket: `github#${REPO}#164`,
      outcome: "deleted",
    });
    expect(await query("select id from tickets")).toEqual([]);
  });

  it("refuses a wrong signature with 401, and takes nothing", async () => {
    const response = await POST(
      post(delivery("opened"), { secret: "wrong-secret" }),
    );

    expect(response.status).toBe(401);
    Refused.parse(await response.json());
    expect(await query("select id from tickets")).toEqual([]);
  });

  it("refuses an unsigned body", async () => {
    const request = post(delivery("opened"));
    request.headers.delete("x-hub-signature-256");

    expect((await POST(request)).status).toBe(401);
  });

  it("answers 503 and takes nothing without a secret", async () => {
    env.secret = undefined;

    const response = await POST(post(delivery("opened")));

    expect(response.status).toBe(503);
    Refused.parse(await response.json());
    expect(await query("select id from tickets")).toEqual([]);
  });

  it("ignores another event or another repository with 204", async () => {
    const ping = await POST(
      post({ zen: "Keep it simple." }, { event: "ping" }),
    );
    const other = await POST(
      post({ ...delivery("opened"), repository: { full_name: "acme/other" } }),
    );

    expect(ping.status).toBe(204);
    expect(other.status).toBe(204);
    expect(await query("select id from tickets")).toEqual([]);
  });

  it("answers 400 to a body that isn't JSON or isn't an issue", async () => {
    const notJson = await POST(post("{not json"));
    const notIssue = await POST(
      post({
        action: "opened",
        issue: { title: "No number" },
        repository: { full_name: REPO },
      }),
    );

    expect(notJson.status).toBe(400);
    expect(BadRequest.parse(await notJson.json()).issues[0].code).toBe(
      "invalid_json",
    );
    expect(notIssue.status).toBe(400);
    expect(
      BadRequest.parse(await notIssue.json()).issues.map((i) => i.path),
    ).toContainEqual(["issue", "number"]);
  });
});
