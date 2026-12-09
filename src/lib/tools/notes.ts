import { z } from "zod";

import { query } from "@/lib/db";

export const Note = z.object({
  id: z.uuid(),
  title: z.string(),
  body: z.string(),
  createdAt: z.date(),
});
export type Note = z.infer<typeof Note>;

/**
 * Saves a note in the notes table. The curriculum's version writes a JSON
 * file, but WorkBot already has a database, so the notes go there.
 */
export async function saveNote(title: string, body: string): Promise<Note> {
  const [row] = await query(
    `insert into notes (title, body) values ($1, $2)
     returning id, title, body, created_at as "createdAt"`,
    [title, body],
  );
  return Note.parse(row);
}

/** Every note, newest first. */
export async function listNotes(): Promise<Note[]> {
  const rows = await query(
    `select id, title, body, created_at as "createdAt"
     from notes order by created_at desc`,
  );
  return rows.map((row) => Note.parse(row));
}
