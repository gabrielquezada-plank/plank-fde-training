import { describe, expect, it } from "vitest";

import { listNotes, saveNote } from "@/lib/tools/notes";

describe("notes", () => {
  it("saves a note and lists it", async () => {
    const note = await saveNote(
      "Refund limit",
      "Agents can refund up to $200.",
    );
    expect(note).toMatchObject({
      title: "Refund limit",
      body: "Agents can refund up to $200.",
    });
    expect(note.createdAt).toBeInstanceOf(Date);
    expect(await listNotes()).toContainEqual(note);
  });
});
