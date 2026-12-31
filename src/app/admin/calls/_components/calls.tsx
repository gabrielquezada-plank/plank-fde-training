"use client";

import { cn } from "cn";
import { Send } from "lucide-react";
import { type FormEvent, useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRealtime } from "@/hooks/use-realtime";
import {
  type Call,
  follow,
  MAX_NOTE,
  type ServerFrame,
} from "@/lib/realtime-model";

/** Every call under way, and a field to write into each. */
export function Calls({
  assistant,
  live,
  canWrite,
}: {
  /** The assistant's name, from the customer's file. */
  assistant: string;
  /** Whether this deployment has a realtime server at all. */
  live: boolean;
  canWrite: boolean;
}) {
  const [calls, setCalls] = useState<Call[]>([]);
  const [refused, setRefused] = useState<string>();
  const onFrame = useCallback((frame: ServerFrame) => {
    setRefused(frame.type === "refused" ? frame.reason : undefined);
    setCalls((before) => follow(before, frame));
  }, []);
  const { connected, send } = useRealtime({ on: live, onFrame });

  return (
    <div className="flex flex-col gap-6">
      <span
        role="status"
        className="inline-flex items-center gap-2 self-start rounded-full border px-3 py-1 text-sm"
      >
        <span
          aria-hidden
          className={cn(
            "size-2 rounded-full",
            connected ? "bg-emerald-500" : "bg-muted-foreground/50",
          )}
        />
        {connected ? "Connected" : "Not connected"}
      </span>
      {!connected && (
        <p className="text-sm text-muted-foreground">
          {live
            ? "The live-call server doesn't answer. This page keeps trying."
            : "This site has no live-call server. The voice line works without it."}
        </p>
      )}
      {refused && (
        <p role="alert" className="text-sm text-destructive">
          {refused}
        </p>
      )}
      {connected && calls.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No calls yet. One shows here when its caller speaks.
        </p>
      )}
      {calls.map((call) => (
        <LiveCall
          key={call.call}
          call={call}
          assistant={assistant}
          canWrite={canWrite && connected}
          onNote={(text) => send({ type: "note", call: call.call, text })}
        />
      ))}
    </div>
  );
}

/** One call: its lines, and the note field until the caller has gone. */
export function LiveCall({
  call: { call, lines, ended },
  assistant,
  canWrite,
  onNote,
}: {
  call: Call;
  assistant: string;
  canWrite: boolean;
  /** Whether the note went out; if not, the field keeps it. */
  onNote: (text: string) => boolean;
}) {
  const [text, setText] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (text.trim() && onNote(text.trim())) setText("");
  }
  return (
    <section
      aria-label={`Call ${call}`}
      className="flex flex-col gap-4 rounded-xl border p-4"
    >
      <h2 className="flex items-center justify-between text-sm font-semibold">
        <span>
          Call <span className="font-mono">{call}</span>
        </span>
        <span className="font-normal text-muted-foreground">
          {ended ? "Ended" : "Under way"}
        </span>
      </h2>
      <ol aria-live="polite" className="flex flex-col gap-2 text-sm">
        {lines.map((line, index) => (
          <li key={index}>
            <span className="font-medium">
              {line.type === "note"
                ? `${line.from}, to the caller`
                : line.role === "caller"
                  ? "Caller"
                  : assistant}
              :
            </span>{" "}
            {line.text}
          </li>
        ))}
      </ol>
      {canWrite && !ended && (
        <form onSubmit={submit} className="flex gap-2">
          <Input
            aria-label={`Write to the caller of ${call}`}
            placeholder="Write to the caller"
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={MAX_NOTE}
          />
          <Button type="submit" variant="outline" disabled={!text.trim()}>
            <Send aria-hidden /> Send
          </Button>
        </form>
      )}
    </section>
  );
}
