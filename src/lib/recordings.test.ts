import { beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { getRecording, listRecordings, saveRecording } from "@/lib/recordings";
import { createRequest, deleteRequest } from "@/lib/requests";

const SCENES = [
  { at: 0, text: "The Requests page." },
  { at: 2, text: "The Policies page." },
];

const request = (title = "Recorded walkthrough") =>
  createRequest({
    title,
    details: "See the recording.",
    team: "operations",
    priority: "normal",
  });

const save = (requestId: string, name: string) =>
  saveRecording({
    requestId,
    name,
    seconds: 13.4,
    scenes: SCENES,
    summary: "0:00–0:01 The Requests page.\n0:02–0:03 The Policies page.",
  });

beforeEach(async () => {
  await query("delete from requests");
});

describe("recordings", () => {
  it("lists a request's recordings newest first, with the scenes parsed", async () => {
    const { id } = await request();
    const first = await save(id, "first.mp4");
    const second = await save(id, "second.mp4");

    const listed = await listRecordings(id);
    expect(listed.map((r) => r.name)).toEqual(["second.mp4", "first.mp4"]);
    expect(listed[0]).toMatchObject({ seconds: 13.4, scenes: SCENES });
    expect(await getRecording(first.id)).toEqual(first);
    expect(await getRecording(second.id)).toEqual(second);
  });

  it("stores the scenes as a JSON array, not as a string", async () => {
    const { id } = await request();
    await save(id, "walk.mp4");
    const [row] = await query<{ kind: string; n: number }>(
      `select jsonb_typeof(scenes) as kind, jsonb_array_length(scenes) as n
       from recordings`,
    );
    expect(row).toEqual({ kind: "array", n: 2 });
  });

  it("keeps requests apart, deletes with the request, and ignores ids that aren't UUIDs", async () => {
    const a = await request("A");
    const b = await request("B");
    await save(a.id, "a.mp4");

    expect(await listRecordings(b.id)).toEqual([]);
    expect(await listRecordings("nope")).toEqual([]);
    expect(await getRecording("nope")).toBeUndefined();

    await deleteRequest(a.id);
    expect(await listRecordings(a.id)).toEqual([]);
  });
});
