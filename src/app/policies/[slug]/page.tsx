import type { Metadata } from "next";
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

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
});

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
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          ← All policies
        </Link>
        <article className="mt-6">
          <h1 className="text-3xl font-bold tracking-tight">{policy.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Updated{" "}
            <time dateTime={policy.updated}>
              {dateFormat.format(new Date(policy.updated))}
            </time>
          </p>
          <MarkdownBody source={policy.body} />
        </article>
      </main>
    </>
  );
}
