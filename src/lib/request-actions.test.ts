import { refresh } from "next/cache";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RequestDetail } from "@/app/requests/[id]/_components/request-detail";
import { setStatus, submitRequest } from "@/lib/request-actions";
import { createRequest, getRequest, listRequests } from "@/lib/requests";
import { query } from "@/lib/db";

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
