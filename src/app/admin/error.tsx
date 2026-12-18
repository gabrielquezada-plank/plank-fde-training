"use client";

import Link from "next/link";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";

/**
 * The admin error boundary. It renders inside the admin layout, so a page
 * that throws leaves the admin navigation in place.
 */
export default function AdminError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest =
    error instanceof Error && "digest" in error
      ? String((error as Error & { digest?: string }).digest ?? "")
      : "";

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-2xl font-bold tracking-tight">
        This page couldn&apos;t load
      </h2>
      <p className="max-w-prose text-muted-foreground">
        Try again, or go back to the admin home. If it keeps happening, share
        the reference below with whoever runs WorkBot.
      </p>
      {digest && (
        <p className="font-mono text-xs text-muted-foreground">
          Reference: {digest}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button className="w-fit" onClick={() => retry()}>
          Try again
        </Button>
        <Link href="/admin" className="text-sm underline underline-offset-4">
          Back to admin
        </Link>
      </div>
    </div>
  );
}
