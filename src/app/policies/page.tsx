import type { Metadata } from "next";

import { PolicyTable } from "@/app/policies/_components/policy-table";
import { SiteHeader } from "@/components/site-header";
import { listPolicies } from "@/lib/policies";

export const metadata: Metadata = {
  title: "Policies",
  description: "The rules the company runs on, each owned by a team.",
};

export default async function PoliciesPage() {
  const policies = await listPolicies();

  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-6 py-16">
        <h1 className="text-3xl font-bold tracking-tight">Policies</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The rules the company runs on, each owned by a team.
        </p>
        <div className="mt-8">
          <PolicyTable policies={policies} />
        </div>
      </main>
    </>
  );
}
