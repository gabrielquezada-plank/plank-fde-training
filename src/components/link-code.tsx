"use client";

import { useEffect, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  type CodeState,
  LINK_MINUTES,
  type Numbers,
  phoneLinks,
} from "@/lib/channel-model";

/** A button that shows a one-time code, and how to send it. */
export function LinkCode({
  label,
  make,
  numbers = {},
  children,
}: {
  label: string;
  make: () => Promise<CodeState>;
  numbers?: Numbers;
  /** Where to send the code, and what sending it does. */
  children: React.ReactNode;
}) {
  const [state, setState] = useState<CodeState>();
  const [pending, start] = useTransition();
  const ask = () =>
    start(async () => {
      try {
        setState(await make());
      } catch {
        setState({ error: "The code couldn't be made. Try again." });
      }
    });

  return (
    <div className="grid gap-3">
      <div>
        <Button variant="outline" size="sm" disabled={pending} onClick={ask}>
          {pending ? "Making a code…" : label}
        </Button>
      </div>
      {state && "error" in state && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state && "code" in state && (
        // The key starts the clock again for a new code.
        <CodeCard
          key={state.code}
          code={state.code}
          numbers={numbers}
          onClose={() => setState(undefined)}
        >
          {children}
        </CodeCard>
      )}
    </div>
  );
}

export function CodeCard({
  code,
  numbers,
  onClose,
  children,
}: {
  code: string;
  numbers: Numbers;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const [expired, setExpired] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), LINK_MINUTES * 60_000);
    return () => clearTimeout(timer);
  }, []);
  const text = `link ${code}`;

  return (
    <Card size="sm">
      <CardContent className="grid gap-3" aria-live="polite">
        {expired ? (
          <p>This code has expired. Ask for a new one.</p>
        ) : (
          <>
            <div className="text-muted-foreground">{children}</div>
            <p className="font-mono text-2xl font-semibold tracking-wider select-all">
              {text}
            </p>
            <div className="flex flex-wrap gap-2">
              {phoneLinks(numbers, text).map(({ label, href }) => (
                <Button
                  key={href}
                  size="sm"
                  nativeButton={false}
                  render={<a href={href} target="_blank" rel="noreferrer" />}
                >
                  {label}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  // Without the clipboard, the code can still be selected.
                  navigator.clipboard?.writeText(text).then(
                    () => setCopied(true),
                    () => {},
                  )
                }
              >
                {copied ? "Copied" : "Copy"}
              </Button>
              <Button variant="ghost" size="sm" onClick={onClose}>
                Close
              </Button>
            </div>
            <p className="text-muted-foreground">
              It works once, for {LINK_MINUTES} minutes. Don&apos;t share it:
              whoever sends it can read this and write as you.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
