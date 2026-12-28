"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { forget, forgetAll } from "@/lib/memory";
import { memoryOwner } from "@/lib/memory-owner";

/*
 * The settings page's Server Functions. Anyone can POST to them with any
 * bound values, so each one reads whose memory it is on the server and
 * scopes every write by it: a request cannot forget someone else's memory. A
 * caller with neither a user nor a visitor id changes nothing.
 */

/** Forgets one of the caller's memories. The id must be a UUID. */
export async function forgetMemory(id: unknown): Promise<void> {
  const parsed = z.uuid().safeParse(id);
  const owner = await memoryOwner();
  if (!parsed.success || !owner) return;
  await forget(owner, parsed.data);
  refresh();
}

/** Forgets every memory the caller has. */
export async function forgetAllMemories(): Promise<void> {
  const owner = await memoryOwner();
  if (!owner) return;
  await forgetAll(owner);
  refresh();
}
