"use client";

import { MessageCircleQuestionIcon } from "lucide-react";
import { useActionState } from "react";

import { PendingButton } from "@/components/pending-button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { SheetAnswer, SheetQuery } from "@/lib/ask-sheet";
import { type AskState, askSheet } from "@/lib/sheet-actions";

/** A question about one sheet, and the answer with the queries behind it. */
export function SheetQuestion({ id }: { id: string }) {
  const [state, action] = useActionState<AskState, FormData>(
    askSheet.bind(null, id),
    {},
  );
  return (
    <section aria-label="Ask about this sheet" className="flex flex-col gap-4">
      <form action={action} className="flex flex-wrap items-center gap-2">
        <Input
          name="question"
          aria-label="Your question about this sheet"
          placeholder="Ask about this sheet"
          defaultValue={state.question}
          maxLength={500}
          required
          className="min-w-60 flex-1"
        />
        <PendingButton
          icon={<MessageCircleQuestionIcon aria-hidden />}
          label="Ask"
          busyLabel="Working it out…"
        />
      </form>
      {state.error && (
        <p role="alert" className="text-destructive">
          {state.error}
        </p>
      )}
      {state.result && <Answer result={state.result} />}
    </section>
  );
}

export function Answer({ result }: { result: SheetAnswer }) {
  const { answer, queries, dollars } = result;
  return (
    <div className="flex flex-col gap-4">
      <div role="status" className="flex flex-col gap-1">
        <p className="text-base font-medium">
          {answer ??
            "WorkBot stopped before it had an answer. Try a narrower question."}
        </p>
        <p className="text-xs text-muted-foreground">
          {queries.length
            ? "The AI wrote this from the queries below. Check its figures against their rows."
            : "The AI ran no query, so no figure here comes from the sheet."}{" "}
          Cost: ${dollars.toFixed(4)}.
        </p>
      </div>
      {queries.length > 0 && (
        <ol aria-label="Queries" className="flex flex-col gap-4">
          {queries.map((query, index) => (
            <li key={index} className="flex flex-col gap-2">
              <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap">
                <code>{query.sql}</code>
              </pre>
              <Outcome query={query} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Outcome({ query }: { query: SheetQuery }) {
  if ("error" in query) {
    return <p className="text-destructive">Refused: {query.error}</p>;
  }
  const { columns, rows, more } = query.result;
  return (
    <>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map((column, index) => (
                <TableHead key={index} className="px-3">
                  {column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => (
              <TableRow key={index}>
                {row.map((cell, i) => (
                  <TableCell key={i} className="px-3 tabular-nums">
                    {cell === null ? "—" : String(cell)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        {more
          ? `The first ${rows.length} rows; the query has more.`
          : `${rows.length} ${rows.length === 1 ? "row" : "rows"}.`}
      </p>
    </>
  );
}
