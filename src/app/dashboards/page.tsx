import type { Metadata } from "next";

import { Generator } from "@/components/generator";
import { SiteHeader } from "@/components/site-header";
import { customer } from "@/lib/customer";
import { Allowed, SignedIn } from "@/components/signed-in";

export const metadata: Metadata = {
  title: "Dashboards",
  description: "Describe a page, and WorkBot builds it from the live requests.",
};

export default function DashboardsPage() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-6 py-16">
        <h1 className="text-3xl font-bold tracking-tight">Dashboards</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Describe a page, and WorkBot builds it from the live requests.
        </p>
        <div className="mt-8">
          <SignedIn role="viewer">
            <Allowed
              role="agent"
              fallback={
                <p className="text-sm text-muted-foreground">
                  Building a page needs the agent role.
                </p>
              }
            >
              <Generator teams={customer.teams} />
            </Allowed>
          </SignedIn>
        </div>
      </main>
    </>
  );
}
