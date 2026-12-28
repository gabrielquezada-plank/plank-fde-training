import Markdown from "react-markdown";

import { InvestigateButton } from "@/components/investigate-button";
import { investigateRequest } from "@/lib/request-actions";
import type { Report } from "@/lib/reports";

// UTC so the server renders the same text wherever it runs.
const written = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/**
 * The request's Research section: the analyst's latest report, with when it
 * was written, how many findings it has and what it cost, and a button that
 * runs a new investigation and replaces it. The page loads the report.
 */
export function Research({
  id,
  report,
  works,
}: {
  id: string;
  report: Report | undefined;
  /** Whether the caller may run one. */
  works: boolean;
}) {
  return (
    <section aria-labelledby="research" className="mt-12 border-t pt-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="research" className="text-xl font-semibold">
            Research
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {report ? (
              <>
                Written{" "}
                <time dateTime={report.createdAt}>
                  {written.format(new Date(report.createdAt))} UTC
                </time>{" "}
                · {report.findings.length} finding
                {report.findings.length === 1 ? "" : "s"} · $
                {report.dollars.toFixed(3)}
              </>
            ) : (
              "No report yet. The analyst searches the knowledge base, and the web when the request needs it."
            )}
          </p>
        </div>
        {works && (
          <form action={investigateRequest.bind(null, id)}>
            <InvestigateButton again={Boolean(report)} />
          </form>
        )}
      </div>
      {report && (
        <div className="prose prose-sm prose-neutral mt-6 max-w-prose rounded-lg border p-6 dark:prose-invert">
          <Markdown>{report.report}</Markdown>
        </div>
      )}
    </section>
  );
}
