import { Fragment, type ReactNode, Suspense } from "react";

import { currentUser, requireUser } from "@/lib/auth";
import { permits, type Role } from "@/lib/roles";

type Props = {
  role: Role;
  children: ReactNode;
  /** Shown while the user is looked up, and by Allowed to everyone else. */
  fallback?: ReactNode;
};

/**
 * A page's content, for a caller with the role; anyone else goes to sign-in
 * or gets the 403 page. The content renders on the request, after the check,
 * so none of it is in the prerendered shell. It starts over for another user:
 * Next.js keeps a visited page alive, with whatever the last one typed.
 */
export function SignedIn({ fallback = null, ...props }: Props) {
  return (
    <Suspense fallback={fallback}>
      <Checked {...props} />
    </Suspense>
  );
}

async function Checked({ role, children }: Omit<Props, "fallback">) {
  const user = await requireUser(role);
  return <Fragment key={user.id}>{children}</Fragment>;
}

/**
 * A control, only for a user whose role can use it. This keeps the page
 * honest; the check that counts is the action's or the route's own.
 */
export function Allowed(props: Props) {
  return (
    <Suspense fallback={null}>
      <Permitted {...props} />
    </Suspense>
  );
}

async function Permitted({ role, children, fallback }: Props) {
  const user = await currentUser();
  return user && permits(user.role, role) ? children : fallback;
}
