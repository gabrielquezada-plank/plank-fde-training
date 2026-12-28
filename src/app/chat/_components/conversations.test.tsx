import { describe, expect, it, vi } from "vitest";

import { Conversations } from "@/app/chat/_components/conversations";

const user = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("@/lib/auth", () => ({ currentUser: async () => user.current }));
vi.mock("next/cache", () => ({ io: async () => {} }));

describe("Conversations", () => {
  it("is another chat for each user and signed out, so none is left open for the next", async () => {
    const keyFor = async (id?: string) => {
      user.current = id && { id };
      const view = await Conversations();
      expect(view.props).toMatchObject({ owner: id });
      return view.key;
    };
    const keys = [await keyFor(), await keyFor("ana"), await keyFor("bo")];
    expect(new Set(keys).size).toBe(3);
    expect(await keyFor("ana")).toBe(keys[1]);
  });
});
