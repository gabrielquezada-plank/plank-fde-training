import { getToolName, type DynamicToolUIPart, type ToolUIPart } from "ai";

import { Badge } from "@/components/ui/badge";

export type ToolPart = ToolUIPart | DynamicToolUIPart;

const labels: Record<ToolPart["state"], string> = {
  "input-streaming": "Preparing",
  "input-available": "Running",
  "approval-requested": "Waiting for approval",
  "approval-responded": "Approved",
  "output-available": "Done",
  "output-error": "Failed",
  "output-denied": "Denied",
};

const show = (value: unknown) =>
  typeof value === "string" ? value : JSON.stringify(value, null, 2);

/**
 * The input in one line, for the summary: its text and number values, such
 * as find's query, cat's path or grep's pattern and path, so a collapsed
 * call still shows where it looked.
 */
export function inputLine(input: unknown): string {
  if (typeof input === "string") return input;
  if (!input || typeof input !== "object") return "";
  return Object.values(input)
    .filter(
      (v): v is string | number =>
        (typeof v === "string" && v.trim() !== "") || typeof v === "number",
    )
    .join(" ");
}

/**
 * One tool call, labeled by its state. While the tool runs it shows the
 * input; once it is done, the output or the error. Collapsed by default.
 */
export function ToolCall({ part }: { part: ToolPart }) {
  const done =
    part.state === "output-available" || part.state === "output-error";

  return (
    // A details element ignores later changes to its open prop once the user
    // has toggled it, so the key remounts it closed when the tool finishes.
    <details
      key={done ? "done" : "running"}
      className="rounded-lg border bg-muted/40 text-sm"
      open={!done}
    >
      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2">
        <span className="font-mono font-medium">{getToolName(part)}</span>
        {part.input !== undefined && (
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
            {inputLine(part.input)}
          </span>
        )}
        <Badge
          variant={part.state === "output-error" ? "destructive" : "secondary"}
          className={done ? undefined : "animate-pulse"}
        >
          {labels[part.state] ?? part.state}
        </Badge>
      </summary>
      <div className="space-y-2 border-t px-3 py-2">
        {part.input !== undefined && (
          <div>
            <div className="text-xs font-medium text-muted-foreground">
              Input
            </div>
            <pre className="overflow-x-auto font-mono text-xs whitespace-pre-wrap">
              {show(part.input)}
            </pre>
          </div>
        )}
        {part.state === "output-available" && (
          <div>
            <div className="text-xs font-medium text-muted-foreground">
              Result
            </div>
            <pre className="overflow-x-auto font-mono text-xs whitespace-pre-wrap">
              {show(part.output)}
            </pre>
          </div>
        )}
        {part.state === "output-error" && (
          <div>
            <div className="text-xs font-medium text-destructive">Error</div>
            <pre className="font-mono text-xs whitespace-pre-wrap text-destructive">
              {part.errorText}
            </pre>
          </div>
        )}
      </div>
    </details>
  );
}
