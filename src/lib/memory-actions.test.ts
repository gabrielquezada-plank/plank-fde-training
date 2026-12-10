import { beforeEach, describe, expect, it, vi } from "vitest";

import { query } from "@/lib/db";
import { listMemories, remember } from "@/lib/memory";

const visitor = vi.hoisted(() => ({ id: "ana" as string | undefined }));

vi.mock("@/lib/visitor", () => ({ visitorId: async () => visitor.id }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

const { forgetAllMemories, forgetMemory } =
  await import("@/lib/memory-actions");
const { refresh } = await import("next/cache");

beforeEach(async () => {
  await query("delete from memories");
  visitor.id = "ana";
  vi.mocked(refresh).mockClear();
  await remember("ana", [
    { kind: "preference", text: "The person prefers short answers." },
    { kind: "people", text: "The person runs the support team." },
  ]);
  await remember("bo", [
    { kind: "case", text: "The person handles order 4411." },
  ]);
});

describe("forgetMemory", () => {
  it("forgets one of the visitor's own memories and refreshes the page", async () => {
    const [first] = await listMemories("ana");

    await forgetMemory(first.id);

    expect((await listMemories("ana")).map((m) => m.text)).toEqual([
      "The person runs the support team.",
    ]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("cannot forget someone else's memory", async () => {
    const [theirs] = await listMemories("bo");

    await forgetMemory(theirs.id);

    expect(await listMemories("bo")).toHaveLength(1);
  });

  it("ignores an id that is not a UUID", async () => {
    await forgetMemory("../everything");
    await forgetMemory(42);

    expect(await listMemories("ana")).toHaveLength(2);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("changes nothing for a caller without a visitor id", async () => {
    const [first] = await listMemories("ana");
    visitor.id = undefined;

    await forgetMemory(first.id);
    await forgetAllMemories();

    expect(await listMemories("ana")).toHaveLength(2);
    expect(await listMemories("bo")).toHaveLength(1);
  });
});

describe("forgetAllMemories", () => {
  it("forgets everything for the visitor and nobody else", async () => {
    await forgetAllMemories();

    expect(await listMemories("ana")).toEqual([]);
    expect(await listMemories("bo")).toHaveLength(1);
    expect(refresh).toHaveBeenCalledOnce();
  });
});
