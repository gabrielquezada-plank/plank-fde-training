import { currentUser, userOf } from "@/lib/auth";
import { userKey } from "@/lib/rate-limit";
import { visitorId } from "@/lib/visitor";

/** Whose memories a page or an action reads: the user's, or else the browser's. */
export async function memoryOwner(): Promise<string | undefined> {
  const user = await currentUser();
  return user ? userKey(user) : visitorId();
}

/** The same for a route, which can also be called with a key. */
export async function personOf(from: Headers): Promise<string | undefined> {
  const user = await userOf(from);
  return user ? userKey(user) : visitorId();
}
