import type { Metadata } from "next";
import Link from "next/link";

import { SiteHeader } from "@/components/site-header";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { listPolicies } from "@/lib/policies";

export const metadata: Metadata = {
  title: "Policies",
  description: "The company policies everyone at WorkBot works by.",
};

export default async function PoliciesPage() {
  const policies = await listPolicies();

  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-6 py-16">
        <h1 className="text-3xl font-bold tracking-tight">Policies</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The company policies everyone at WorkBot works by.
        </p>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {policies.map((policy) => (
            <li key={policy.slug}>
              <Link
                href={`/policies/${policy.slug}`}
                className="block h-full rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Card className="h-full transition-colors hover:bg-muted/50">
                  <CardHeader>
                    <CardTitle>{policy.title}</CardTitle>
                    <CardDescription>{policy.summary}</CardDescription>
                  </CardHeader>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
