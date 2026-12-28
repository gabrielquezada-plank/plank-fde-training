import { vi } from "vitest";

import type { Role, User } from "@/lib/roles";

/** Who a test runs as; its paid calls count against `user:${TESTER.id}`. */
export const TESTER = {
  id: "7e57e700-0000-4000-8000-000000000001",
  name: "Test User",
  kind: "person",
} as const;

/**
 * src/lib/auth.ts for a test about something else, with a caller already
 * signed in as `role`. The checks themselves are tested on the real module,
 * in src/lib/auth.test.ts.
 */
export async function signedIn(role: Role = "admin") {
  const user = async (): Promise<User> => ({ ...TESTER, role });
  return {
    ...(await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth")),
    currentUser: user,
    requireUser: user,
    authorized: user,
  };
}
