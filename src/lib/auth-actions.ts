"use server";

import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  createUser,
  endSession,
  issueKey,
  NameTaken,
  requireUser,
  revokeKey,
  safeNext,
  SESSION_COOKIE,
  SESSION_SECONDS,
  startSession,
} from "@/lib/auth";
import { addressOf, hit, SIGN_IN } from "@/lib/rate-limit";
import { NewUser } from "@/lib/roles";

export type SignInState = { error?: string };

/**
 * Exchanges a key for a 7-day session. Public, so attempts count against the
 * caller's address: the visitor cookie is the caller's to drop.
 */
export async function signIn(
  _state: SignInState,
  form: FormData,
): Promise<SignInState> {
  const from = await headers();
  const { allowed } = await hit(
    `${SIGN_IN.scope}:${addressOf(from)}`,
    SIGN_IN.limit,
    new Date(),
    SIGN_IN.per,
  );
  if (!allowed) return { error: SIGN_IN.message };

  const key = form.get("key");
  const token =
    typeof key === "string" ? await startSession(key.trim()) : undefined;
  if (!token)
    return { error: "That key doesn't work. Check it, or ask an admin." };
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    // Next.js says how the request came; only a plain http one goes without.
    secure: from.get("x-forwarded-proto") !== "http",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
  redirect(safeNext(form.get("next")));
}

/** Ends the caller's own session, whoever they are. */
export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await endSession(token);
  jar.delete(SESSION_COOKIE);
  redirect("/");
}

/** A new key goes back once, to show; nothing can show it again. */
export type UserState = { error?: string; key?: string; name?: string };

/** Adds a person or a service, with a first key. */
export async function addUser(
  _state: UserState,
  form: FormData,
): Promise<UserState> {
  await requireUser("admin");
  const input = NewUser.safeParse(Object.fromEntries(form));
  if (!input.success) return { error: input.error.issues[0].message };
  try {
    const { id, name } = await createUser(input.data);
    const key = await issueKey(id);
    refresh();
    return { key, name };
  } catch (error) {
    if (error instanceof NameTaken) return { error: error.message };
    console.error("addUser:", error);
    return { error: "WorkBot couldn't add the user. Try again." };
  }
}

/** Another key for a user, so the old one can be replaced before it ends. */
export async function addKey(userId: unknown): Promise<UserState> {
  await requireUser("admin");
  const id = z.uuid().safeParse(userId);
  if (!id.success) return { error: "There is no such user." };
  try {
    const key = await issueKey(id.data);
    refresh();
    return { key };
  } catch (error) {
    console.error("addKey:", error);
    return { error: "WorkBot couldn't issue the key. Try again." };
  }
}

export async function endKey(keyId: unknown): Promise<void> {
  await requireUser("admin");
  const id = z.uuid().safeParse(keyId);
  if (id.success && (await revokeKey(id.data))) refresh();
}
