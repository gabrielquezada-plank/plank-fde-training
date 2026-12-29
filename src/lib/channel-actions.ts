"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { requireUser } from "@/lib/auth";
import type { CodeState } from "@/lib/channel-model";
import { linkCode, unlink } from "@/lib/channels";
import { readConversation } from "@/lib/history";
import { memoryOwner } from "@/lib/memory-owner";
import { hit, LINK_CODES, userKey } from "@/lib/rate-limit";
import { logError } from "@/lib/redact";

/*
 * Linking a phone or Slack. The chat is public, so the 2 actions for it are
 * too: each reads who is asking on the server, and reaches only what is theirs.
 */

async function codeFor(
  person: string,
  conversation: string,
): Promise<CodeState> {
  const { allowed } = await hit(
    `${LINK_CODES.scope}:${person}`,
    LINK_CODES.limit,
    new Date(),
    LINK_CODES.per,
  );
  if (!allowed) return { error: LINK_CODES.message };
  return { code: await linkCode(person, conversation) };
}

/** A code that continues one of the caller's chats from a phone. */
export async function makePhoneCode(id: unknown): Promise<CodeState> {
  const parsed = z.string().safeParse(id);
  const person = await memoryOwner();
  try {
    if (
      !parsed.success ||
      !person ||
      !(await readConversation(parsed.data, person))
    ) {
      return { error: "Send a message in this chat first, then try again." };
    }
    return await codeFor(person, parsed.data);
  } catch (error) {
    logError("makePhoneCode:", error);
    return { error: "The code couldn't be made. Try again." };
  }
}

/** A code that makes a Slack account the caller's, with a new conversation. */
export async function makeSlackCode(): Promise<CodeState> {
  const user = await requireUser("viewer");
  try {
    return await codeFor(userKey(user), crypto.randomUUID());
  } catch (error) {
    logError("makeSlackCode:", error);
    return { error: "The code couldn't be made. Try again." };
  }
}

/** Ends one of the caller's links. */
export async function unlinkChannel(id: unknown): Promise<void> {
  const parsed = z.uuid().safeParse(id);
  const person = await memoryOwner();
  if (!parsed.success || !person) return;
  await unlink(person, parsed.data);
  refresh();
}
