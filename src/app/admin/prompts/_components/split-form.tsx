"use client";

import { useActionState, useState } from "react";

import { PendingButton } from "@/components/pending-button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { saveSplit } from "@/lib/prompt-actions";
import type { PromptVersion } from "@/lib/prompts";

/** Oct 25, 2026, in UTC so the server and the browser agree. */
export const dateOf = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));

/**
 * One card per version, newest first, each with its share of the traffic,
 * and a button that saves the whole split at once, unless it is read-only.
 */
export function SplitForm({
  versions,
  readOnly,
}: {
  versions: PromptVersion[];
  readOnly: boolean;
}) {
  const [state, action] = useActionState(saveSplit, {});
  // Controlled, because React resets a form's fields after each action: an
  // uncontrolled split would jump back to the saved one after an error.
  const [shares, setShares] = useState(() =>
    Object.fromEntries(versions.map((v) => [v.version, String(v.share)])),
  );
  return (
    <form action={action} className="flex flex-col gap-6">
      {versions.map((version) => (
        <Card key={version.version}>
          <CardHeader className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <h3 className="font-semibold">Version {version.version}</h3>
            <p className="text-sm text-muted-foreground">{version.note}</p>
            <p className="text-sm text-muted-foreground">
              <time dateTime={version.createdAt}>
                {dateOf(version.createdAt)}
              </time>
            </p>
            <label className="ml-auto flex items-center gap-2 text-sm">
              <span className="sr-only">
                Version {version.version}&apos;s share
              </span>
              <Input
                name={`share-${version.version}`}
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                disabled={readOnly}
                step={1}
                value={shares[version.version] ?? ""}
                onChange={(event) =>
                  setShares((current) => ({
                    ...current,
                    [version.version]: event.target.value,
                  }))
                }
                className="w-20 text-right tabular-nums"
              />
              %
            </label>
          </CardHeader>
          <CardContent>
            {/* The prompt is text for the model: shown as text, never as HTML. */}
            <pre className="max-h-96 overflow-auto rounded-lg border p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
              {version.text}
            </pre>
          </CardContent>
        </Card>
      ))}
      {!readOnly && (
        <div className="flex flex-col items-start gap-2">
          <PendingButton label="Save the split" busyLabel="Saving…" />
          <p className="text-sm text-muted-foreground">
            The shares must add up to 100.
          </p>
          {state.saved && (
            <p role="status" className="text-sm text-muted-foreground">
              Split saved.
            </p>
          )}
          {state.error && (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          )}
        </div>
      )}
    </form>
  );
}
