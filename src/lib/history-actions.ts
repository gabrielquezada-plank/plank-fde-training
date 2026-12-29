"use server";

import { z } from "zod";

import { deleteConversation, deleteConversations } from "@/lib/history";
import { memoryOwner } from "@/lib/memory-owner";

/*
 * Deleting conversations from the server. Anyone can POST to these with any
 * value, so each reads who is asking on the server, and deletes only theirs.
 */

/** Deletes one of the caller's conversations. */
export async function forgetConversation(id: unknown): Promise<void> {
  const parsed = z.string().safeParse(id);
  const person = await memoryOwner();
  if (!parsed.success || !person) return;
  await deleteConversation(parsed.data, person);
}

/** Deletes every conversation the caller has. */
export async function forgetAllConversations(): Promise<void> {
  const person = await memoryOwner();
  if (person) await deleteConversations(person);
}
