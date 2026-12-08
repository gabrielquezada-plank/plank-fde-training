"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";

/** The app's error boundary: shown when a page throws while rendering. */
export default function Error({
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
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-4 px-4 py-16">
      <p className="font-mono text-sm text-muted-foreground">Error</p>
      <h1 className="text-3xl font-bold tracking-tight">
        Something went wrong
      </h1>
      <p className="max-w-prose text-muted-foreground">
        WorkBot couldn&apos;t load this page. Try again, and if it keeps
        happening, share the reference below with whoever runs WorkBot.
      </p>
      {digest && (
        <p className="font-mono text-xs text-muted-foreground">
          Reference: {digest}
        </p>
      )}
      <Button className="w-fit" onClick={() => retry()}>
        Try again
      </Button>
    </main>
  );
}
