import { refresh } from "next/cache";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RequestDetail } from "@/app/requests/[id]/_components/request-detail";
import { currentTrace } from "@/lib/caller";
import { investigate } from "@/lib/investigate";
import { ingest } from "@/lib/documents";
import {
  investigateRequest,
  setStatus,
  submitDocument,
  submitRequest,
} from "@/lib/request-actions";
import { latestReport } from "@/lib/reports";
import { createRequest, getRequest, listRequests } from "@/lib/requests";
import { query } from "@/lib/db";
import { RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { TESTER } from "@/lib/fixtures/signed-in";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

// The analyst is paid and slow; the action's own work is what's tested here.
vi.mock("@/lib/investigate", () => ({ investigate: vi.fn() }));
// No visitor cookie and no request headers outside a real request.
vi.mock("@/lib/visitor", async (original) => ({
  ...(await original<typeof import("@/lib/visitor")>()),
  visitorId: async () => "tester",
}));

// The model reads the document; the action's own checks are what's tested here.
vi.mock("@/lib/documents", async (original) => ({
  ...(await original<typeof import("@/lib/documents")>()),
  ingest: vi.fn(),
}));

// refresh() only works inside a real Server Action; record the call instead.
vi.mock("next/cache", async (original) => ({
  ...(await original<typeof import("next/cache")>()),
  refresh: vi.fn(),
}));

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

const valid = {
  title: "  Guest wifi password rotation ",
  details: "Rotate it before the event.",
  team: "support",
  priority: "low",
};

beforeEach(async () => {
  vi.mocked(refresh).mockClear();
  await query("delete from requests");
});

describe("submitRequest", () => {
  it("returns one error per failing field and keeps what was typed", async () => {
    const state = await submitRequest(
      {},
      form({ ...valid, title: "   ", details: "", team: "design" }),
    );
    expect(state.errors?.title).toEqual(["Enter a title."]);
    expect(state.errors?.details).toEqual(["Add some details."]);
    expect(state.errors?.team).toEqual(["Choose a team."]);
    expect(state.errors?.priority).toBeUndefined();
    expect(state.values).toEqual({
      title: "   ",
      details: "",
      team: "design",
      priority: "low",
    });
    expect(await listRequests()).toEqual([]);
  });

  it("creates the request and redirects to /requests", async () => {
    const redirect = await submitRequest({}, form(valid)).then(
      () => null,
      (error: { digest?: string }) => error,
    );
    expect(redirect?.digest).toMatch(/^NEXT_REDIRECT;.*;\/requests;/);

    const [created] = await listRequests();
    expect(created).toMatchObject({
      title: "Guest wifi password rotation",
      details: "Rotate it before the event.",
      team: "support",
      priority: "low",
      status: "open",
    });
  });
});

describe("setStatus", () => {
  const fileOne = () =>
    createRequest({
      title: "Replace the lobby badge reader",
      details: "It rejects every card since Monday.",
      team: "operations",
    });
  const rejection = (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (error: Error & { digest?: string }) => error,
    );

  it("sets the request to the submitted status and refreshes the page", async () => {
    const { id } = await fileOne();

    await setStatus(id, "in_progress");

    expect((await getRequest(id))?.status).toBe("in_progress");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("re-renders the detail page with the new badge and buttons", async () => {
    const { id } = await fileOne();
    await setStatus(id, "done");

    const html = renderToStaticMarkup(await RequestDetail({ id }));
    expect(html).toMatch(/data-status="done"[^>]*>(?:<[^>]+>)*Done</);
    const labels = [...html.matchAll(/<button[^>]*>([^<]+)</g)].map(
      ([, label]) => label,
    );
    expect(labels).toEqual(["Open", "In Progress"]);
  });

  it("answers an unknown id with a 404", async () => {
    const error = await rejection(setStatus(crypto.randomUUID(), "done"));
    expect(error?.digest).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([["archived"], [""]])(
    "rejects the invalid status %j and leaves the request as it was",
    async (status) => {
      const { id } = await fileOne();

      const error = await rejection(setStatus(id, status));

      expect(error?.message).toBe("Invalid status.");
      expect((await getRequest(id))?.status).toBe("open");
      expect(refresh).not.toHaveBeenCalled();
    },
  );

  it("rejects a missing status", async () => {
    const { id } = await fileOne();
    const error = await rejection(setStatus(id, undefined));
    expect(error?.message).toBe("Invalid status.");
  });
});

describe("submitDocument", () => {
  beforeEach(async () => {
    await query("delete from rate_limits");
    vi.mocked(ingest).mockReset();
  });

  it("refuses a file by its bytes, before the rate limit and the model", async () => {
    // 16 zero bytes: not a PNG, whatever the name says. A zero-byte
    // file would stop earlier at "Choose a document to file."
    const scan = new File([new Uint8Array(16)], "scan.png", {
      type: "image/png",
    });

    const data = new FormData();
    data.set("document", scan);
    expect(await submitDocument({}, data)).toEqual({
      error: "scan.png isn't a PDF, PNG, JPEG, WebP, or Word file.",
    });
    expect(ingest).not.toHaveBeenCalled();
    expect(await query("select count(*)::int as n from requests")).toEqual([
      { n: 0 },
    ]);
    expect(await query("select count(*)::int as n from rate_limits")).toEqual([
      { n: 0 },
    ]);
  });

  it("reads a PDF renamed .png as a PDF", async () => {
    vi.mocked(ingest).mockRejectedValue(new Error("stop here"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const data = new FormData();
    data.set(
      "document",
      new File(["%PDF-1.7"], "invoice.png", { type: "image/png" }),
    );

    await submitDocument({}, data);

    expect(vi.mocked(ingest).mock.calls[0][0]).toMatchObject({
      mediaType: "application/pdf",
    });
  });

  it("answers a file that can't be read with an error, not a crash", async () => {
    const broken = new File([new Uint8Array(16)], "scan.png", {
      type: "image/png",
    });
    vi.spyOn(broken, "arrayBuffer").mockImplementation(() => {
      throw new Error("read failed");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const data = new FormData();
    data.set("document", broken);
    expect(await submitDocument({}, data)).toEqual({
      error:
        "WorkBot couldn't read that document. Try again, or fill in the form.",
    });
    expect(ingest).not.toHaveBeenCalled();
  });
});

describe("investigateRequest", () => {
  const FINDING = {
    text: "Agents can approve refunds up to $200 per order.",
    source: "policies/customer-refunds#what-agents-can-approve",
  };

  beforeEach(async () => {
    await query("delete from rate_limits");
    vi.mocked(investigate).mockReset();
    vi.mocked(investigate).mockResolvedValue({
      report: `No: the limit is $200.\n\nSources: ${FINDING.source}`,
      complete: true,
      stopped: "answered",
      findings: [FINDING],
      log: [],
      steps: 5,
      usage: { inputTokens: 1000, outputTokens: 100 },
      total: 0.003,
    });
  });

  it("investigates the request's title and details, files the report and refreshes", async () => {
    const request = await createRequest({
      title: "A $250 refund",
      details: "Can a support agent approve it alone?",
      team: "support",
      priority: "normal",
    });

    const seen = vi.fn();
    vi.mocked(investigate).mockImplementationOnce(async (...args) => {
      seen(currentTrace());
      return (await vi.mocked(investigate).getMockImplementation()!(...args))!;
    });
    await investigateRequest(request.id);

    // Its tools check the role of whoever pressed the button.
    expect(seen).toHaveBeenCalledWith({
      caller: `user:${TESTER.id}`,
      role: "admin",
      userId: TESTER.id,
      name: "investigate",
    });
    expect(vi.mocked(investigate).mock.calls[0][0]).toBe(
      "A $250 refund\n\nCan a support agent approve it alone?",
    );
    expect(await latestReport(request.id)).toMatchObject({
      report: `No: the limit is $200.\n\nSources: ${FINDING.source}`,
      findings: [FINDING],
      dollars: 0.003,
    });
    expect(refresh).toHaveBeenCalledOnce();

    // The page shows the report with its count and cost.
    const html = renderToStaticMarkup(await RequestDetail({ id: request.id }));
    expect(html).toContain("1 finding · $0.003");
    expect(html).toContain(FINDING.source);
    expect(html).toContain("Investigate again");
  });

  it("answers an unknown id with a 404, without investigating", async () => {
    await expect(
      investigateRequest("00000000-0000-4000-8000-000000000000"),
    ).rejects.toThrow();
    await expect(investigateRequest(42)).rejects.toThrow();
    expect(investigate).not.toHaveBeenCalled();
  });

  it("stops before the model when the caller is over the hourly limit", async () => {
    const request = await createRequest({
      title: "Over the limit",
      details: "x",
      team: "support",
      priority: "normal",
    });
    // This hour's window, as hit() computes it, already full.
    const hour = 60 * 60 * 1000;
    await query(
      `insert into rate_limits (key, window_start, count) values ($1, $2, $3)`,
      [
        `user:${TESTER.id}`,
        new Date(Math.floor(Date.now() / hour) * hour).toISOString(),
        RATE_LIMIT_PER_HOUR,
      ],
    );
    await expect(investigateRequest(request.id)).rejects.toThrow(
      /Too many requests/,
    );
    expect(investigate).not.toHaveBeenCalled();
  });
});
