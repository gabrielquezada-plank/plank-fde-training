import type { Metadata } from "next";
import { Suspense } from "react";

import { SignInForm } from "@/app/sign-in/_components/sign-in-form";
import { SiteHeader } from "@/components/site-header";
import { safeNext } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Exchange your key for a 7-day session.",
};

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-md px-6 py-16">
        <h1 className="text-3xl font-bold tracking-tight">Sign in</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Enter the key an admin gave you. It keeps you signed in on this
          browser for 7 days.
        </p>
        <div className="mt-8">
          {/* The page to return to is in the query, which is request data. */}
          <Suspense fallback={null}>
            {searchParams.then(({ next }) => (
              <SignInForm next={safeNext(next)} />
            ))}
          </Suspense>
        </div>
      </main>
    </>
  );
}
