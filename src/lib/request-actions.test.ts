import { beforeEach, describe, expect, it } from "vitest";

import { submitRequest } from "@/lib/request-actions";
import { listRequests } from "@/lib/requests";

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

beforeEach(() => {
  delete (globalThis as Record<symbol, unknown>)[
    Symbol.for("workbot.requests")
  ];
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
