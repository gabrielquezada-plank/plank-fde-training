import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { MarkdownBody } from "@/app/policies/[slug]/_components/markdown-body";
import { SiteHeader } from "@/components/site-header";
import { getPolicy, listPolicies } from "@/lib/policies";

// Every policy is prerendered at build time. Any other slug renders on
// request and calls notFound(), which answers with a 404.
//
// The page reads the slug outside <Suspense> on purpose: a streamed shell
// would send a 200 before notFound() ran. So navigations here block on the
// server instead of being instant.
export const instant = false;

export async function generateStaticParams() {
  const policies = await listPolicies();
  return policies.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/policies/[slug]">): Promise<Metadata> {
  const policy = await getPolicy((await params).slug);
  if (!policy) return {};
  return { title: policy.title, description: policy.summary };
}

export default async function PolicyPage({
  params,
}: PageProps<"/policies/[slug]">) {
  const policy = await getPolicy((await params).slug);
  if (!policy) notFound();

  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl px-6 py-16">
        <Link
          href="/policies"
          className="inline-flex items-center gap-1.5 text-sm font-medium hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Policies
        </Link>
        <article className="mt-8">
          <p className="text-sm text-muted-foreground">
            {policy.owner} · updated{" "}
            <time dateTime={policy.updated}>{policy.updated}</time>
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">
            {policy.title}
          </h1>
          <MarkdownBody source={policy.body} />
        </article>
      </main>
    </>
  );
}
