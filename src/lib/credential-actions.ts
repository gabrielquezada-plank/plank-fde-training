"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { requireUser } from "@/lib/auth";
import { GitHubToken, revokeToken, saveToken } from "@/lib/credentials";
import { logError } from "@/lib/redact";

export type ConnectState = { error?: string };

/** Keeps the caller's own GitHub token. Nothing sends it back afterwards. */
export async function connectGitHub(
  _state: ConnectState,
  form: FormData,
): Promise<ConnectState> {
  const user = await requireUser("agent");
  const token = GitHubToken.safeParse(form.get("token"));
  if (!token.success) return { error: token.error.issues[0].message };
  try {
    await saveToken(user.id, "github", token.data);
  } catch (error) {
    logError("connectGitHub:", error);
    return { error: "WorkBot couldn't keep the token. Try again." };
  }
  refresh();
  return {};
}

/** Deletes the caller's own token. */
export async function disconnectGitHub(): Promise<void> {
  const user = await requireUser("agent");
  await revokeToken(user.id, "github");
  refresh();
}

/** Deletes anyone's token, for an admin. */
export async function revokeConnection(userId: unknown): Promise<void> {
  await requireUser("admin");
  const id = z.uuid().safeParse(userId);
  if (id.success && (await revokeToken(id.data, "github"))) refresh();
}
