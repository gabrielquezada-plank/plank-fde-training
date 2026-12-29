import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { traceSummary } from "@/lib/tracing";
import { requireUser } from "@/lib/auth";

/** Spend to the hundredth of a cent, as a call costs fractions of one. */
export const money = (dollars: number | null) =>
  dollars === null ? "—" : `$${dollars.toFixed(4)}`;

const ms = (value: number | null) =>
  value === null ? "—" : `${Math.round(value)}`;

/** HH:MM:SS in UTC. */
export const clock = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "UTC",
  }).format(new Date(iso));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A visitor's id by its start, a phone by its end; other callers in full. */
export function Caller({ caller }: { caller: string }) {
  // A phone's number isn't for everyone who may read the traces.
  const phone = /^(whatsapp|sms):/.exec(caller)?.[1];
  const shown = phone ? `${phone}:…${caller.slice(-4)}` : caller;
  return (
    <span className="font-mono text-xs" title={shown}>
      {UUID.test(caller) ? caller.slice(0, 8) : shown}
    </span>
  );
}

const head = "px-3";
const cell = "px-3 py-2.5";
const number = "px-3 py-2.5 text-right tabular-nums";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tracking-tight tabular-nums">
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

/** The last 24 hours of model calls: totals, spend by caller and prompt, and the latest. */
export async function Traces() {
  await requireUser("viewer");
  const summary = await traceSummary(24);
  const errorRate = summary.calls ? (summary.errors / summary.calls) * 100 : 0;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Calls" value={String(summary.calls)} />
        <Stat label="Spend" value={money(summary.dollars)} />
        <Stat label="Errors" value={`${errorRate.toFixed(1)}%`} />
        <Stat
          label="Latency p50 / p95"
          value={`${ms(summary.p50)} / ${ms(summary.p95)} ms`}
        />
      </div>

      {summary.calls === 0 ? (
        <p className="mt-8 text-sm text-muted-foreground">
          No model calls in the last 24 hours.
        </p>
      ) : (
        <>
          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <section aria-labelledby="by-caller">
              <h2
                id="by-caller"
                className="mb-2 text-sm font-medium text-muted-foreground"
              >
                Spend by caller
              </h2>
              <div className="rounded-xl border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className={head}>Caller</TableHead>
                      <TableHead className={`${head} text-right`}>
                        Calls
                      </TableHead>
                      <TableHead className={`${head} text-right`}>
                        Spend
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.byCaller.map((row, index) => (
                      // Keys reach the browser, and a caller can be a phone number.
                      <TableRow key={index}>
                        <TableCell className={cell}>
                          <Caller caller={row.caller} />
                        </TableCell>
                        <TableCell className={number}>{row.calls}</TableCell>
                        <TableCell className={number}>
                          {money(row.dollars)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </section>

            <section aria-labelledby="by-prompt">
              <h2
                id="by-prompt"
                className="mb-2 text-sm font-medium text-muted-foreground"
              >
                By prompt version
              </h2>
              {summary.byPrompt.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No calls with a prompt version.
                </p>
              ) : (
                <div className="rounded-xl border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className={head}>Prompt</TableHead>
                        <TableHead className={`${head} text-right`}>
                          Calls
                        </TableHead>
                        <TableHead className={`${head} text-right`}>
                          Spend
                        </TableHead>
                        <TableHead className={`${head} text-right`}>
                          p50
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.byPrompt.map((row) => (
                        <TableRow key={row.prompt}>
                          <TableCell className={`${cell} font-mono text-xs`}>
                            {row.prompt}
                          </TableCell>
                          <TableCell className={number}>{row.calls}</TableCell>
                          <TableCell className={number}>
                            {money(row.dollars)}
                          </TableCell>
                          <TableCell className={number}>
                            {ms(row.p50)} ms
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          </div>

          <section aria-labelledby="latest" className="mt-8">
            <h2
              id="latest"
              className="mb-2 text-sm font-medium text-muted-foreground"
            >
              Latest calls
            </h2>
            <div className="rounded-xl border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={head}>When</TableHead>
                    <TableHead className={head}>Caller</TableHead>
                    <TableHead className={head}>Call</TableHead>
                    <TableHead className={head}>Model</TableHead>
                    <TableHead className={`${head} text-right`}>
                      In / cached / out
                    </TableHead>
                    <TableHead className={`${head} text-right`}>
                      Spend
                    </TableHead>
                    <TableHead className={`${head} text-right`}>Time</TableHead>
                    <TableHead className={head}>Result</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.latest.map((trace) => (
                    <TableRow key={trace.id}>
                      <TableCell className={`${cell} text-muted-foreground`}>
                        <time dateTime={trace.createdAt}>
                          {clock(trace.createdAt)}
                        </time>
                      </TableCell>
                      <TableCell className={cell}>
                        <Caller caller={trace.caller} />
                      </TableCell>
                      <TableCell className={cell}>{trace.name}</TableCell>
                      <TableCell className={`${cell} text-muted-foreground`}>
                        {trace.model}
                      </TableCell>
                      <TableCell className={number}>
                        {trace.input} / {trace.cached} / {trace.output}
                      </TableCell>
                      <TableCell className={number}>
                        {money(trace.dollars)}
                      </TableCell>
                      <TableCell className={number}>{trace.ms} ms</TableCell>
                      <TableCell className={cell}>
                        {trace.ok ? (
                          <Badge variant="secondary">ok</Badge>
                        ) : (
                          <span className="flex flex-col gap-1">
                            <Badge
                              variant="destructive"
                              title={trace.error ?? undefined}
                            >
                              error
                            </Badge>
                            {trace.error && (
                              <span className="text-xs whitespace-normal text-muted-foreground">
                                {trace.error}
                              </span>
                            )}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
