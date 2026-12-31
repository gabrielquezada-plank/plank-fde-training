import type { Metadata } from "next";

import { Calls } from "@/app/admin/calls/_components/calls";
import { SignedIn } from "@/components/signed-in";
import { currentUser } from "@/lib/auth";
import { customer } from "@/lib/customer";
import { REALTIME_URL } from "@/lib/env";
import { permits } from "@/lib/roles";

export const metadata: Metadata = {
  title: "Calls · Admin",
  description: "The voice calls under way, as they are spoken.",
};

async function LiveCalls() {
  const user = await currentUser();
  return (
    <Calls
      assistant={customer.assistant}
      live={Boolean(REALTIME_URL)}
      canWrite={permits(user?.role, "agent")}
    />
  );
}

export default function AdminCallsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Calls</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The voice calls under way, line by line, from when you open this page.
        An agent can write to the caller. Nothing is kept: closing the page
        clears it.
      </p>
      <div className="mt-6">
        <SignedIn role="viewer">
          <LiveCalls />
        </SignedIn>
      </div>
    </>
  );
}
