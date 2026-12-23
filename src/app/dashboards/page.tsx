import type { Metadata } from "next";

import { Generator } from "@/components/generator";
import { SiteHeader } from "@/components/site-header";
import { customer } from "@/lib/customer";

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
          <Generator teams={customer.teams} />
        </div>
      </main>
    </>
  );
}
