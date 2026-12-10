"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { forget, forgetAll } from "@/lib/memory";
import { visitorId } from "@/lib/visitor";

/*
 * The settings page's Server Functions. Anyone can POST to them with any
 * bound values, so each one reads the visitor on the server and scopes every
 * write by it: a request cannot forget someone else's memory. A caller
 * without a visitor id changes nothing.
 */

/** Forgets one of the visitor's memories. The id must be a UUID. */
export async function forgetMemory(id: unknown): Promise<void> {
  const parsed = z.uuid().safeParse(id);
  const visitor = await visitorId();
  if (!parsed.success || !visitor) return;
  await forget(visitor, parsed.data);
  refresh();
}

/** Forgets every memory the visitor has. */
export async function forgetAllMemories(): Promise<void> {
  const visitor = await visitorId();
  if (!visitor) return;
  await forgetAll(visitor);
  refresh();
}
