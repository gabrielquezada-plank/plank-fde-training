import { money } from "@/app/admin/traces/_components/traces";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MEASURED } from "@/lib/eval";
import { readBoard, type ScoreLine } from "@/lib/scoreboard";
import { failovers } from "@/lib/tracing";
import { requireUser } from "@/lib/auth";

const head = "px-3";
const cell = "px-3 py-2.5";
const number = "px-3 py-2.5 text-right tabular-nums";
const percent = (x: number) => `${(x * 100).toFixed(1)}%`;

/** The last means as a line, 0 at the bottom and 1 at the top. */
export function Sparkline({ means }: { means: number[] }) {
  const width = 120;
  const height = 28;
  const step = means.length > 1 ? width / (means.length - 1) : 0;
  const points = means
    .map((m, i) => `${(i * step).toFixed(1)},${((1 - m) * height).toFixed(1)}`)
    .join(" ");
  return (
    <svg
      role="img"
      aria-label={`Last ${means.length} means: ${means.map((m) => m.toFixed(2)).join(", ")}`}
      width={width}
      height={height}
      viewBox={`-2 -2 ${width + 4} ${height + 4}`}
      className="text-primary"
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="mt-8 first:mt-0">
      <h2 id={id} className="mb-2 text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

function Runs({ task, lines }: { task: string; lines: ScoreLine[] }) {
  const last = lines.at(-1)!;
  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center justify-between gap-4">
        <h3 className="font-medium">
          {task}{" "}
          <span className="text-sm font-normal text-muted-foreground tabular-nums">
            last {last.mean.toFixed(2)} ± {last.margin.toFixed(2)}
          </span>
        </h3>
        <Sparkline means={lines.slice(-20).map((l) => l.mean)} />
      </div>
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={head}>When</TableHead>
              <TableHead className={head}>Commit</TableHead>
              <TableHead className={head}>Suite</TableHead>
              <TableHead className={`${head} text-right`}>Cases</TableHead>
              <TableHead className={`${head} text-right`}>Mean</TableHead>
              <TableHead className={`${head} text-right`}>Hard</TableHead>
              <TableHead className={`${head} text-right`}>Spend</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...lines].reverse().map((l) => (
              <TableRow key={`${l.at}-${l.commit}`}>
                <TableCell className={`${cell} tabular-nums`}>
                  {l.at.slice(0, 16).replace("T", " ")}
                </TableCell>
                <TableCell className={`${cell} font-mono text-xs`}>
                  {l.commit.slice(0, 7)}
                </TableCell>
                <TableCell className={cell}>
                  {l.suite}
                  {l.prompt && (
                    <span className="block text-xs text-muted-foreground">
                      {l.prompt}
                    </span>
                  )}
                </TableCell>
                <TableCell className={number}>
                  {l.cases} × {l.runs}
                </TableCell>
                <TableCell className={number}>
                  {l.mean.toFixed(2)} ± {l.margin.toFixed(2)}
                </TableCell>
                <TableCell className={number}>{l.hard}</TableCell>
                <TableCell className={number}>{money(l.dollars)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** The scoreboard per task, the day's fallbacks, the frameworks and the fleet. */
export async function Evals() {
  await requireUser("viewer");
  const [board, fallbacks] = await Promise.all([readBoard(), failovers(24)]);
  const byTask = MEASURED.map(
    (task) => [task, board.lines.filter((l) => l.task === task)] as const,
  ).filter(([, lines]) => lines.length);
  const { fleet } = board;

  return (
    <>
      <Section id="scoreboard" title="Scoreboard">
        {byTask.length === 0 ? (
          <Empty>
            No recorded run yet. Record one with pnpm eval --task all --record.
          </Empty>
        ) : (
          byTask.map(([task, lines]) => (
            <Runs key={task} task={task} lines={lines} />
          ))
        )}
      </Section>

      <Section id="fallbacks" title="Fallbacks, last 24 hours">
        <p className="mb-2 text-sm">
          {fallbacks.failed} failed calls, {fallbacks.answered} answered by the
          next model.
        </p>
        {fallbacks.models.length === 0 ? (
          <Empty>No model calls in the last 24 hours.</Empty>
        ) : (
          <div className="rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={head}>Model</TableHead>
                  <TableHead className={`${head} text-right`}>Calls</TableHead>
                  <TableHead className={`${head} text-right`}>
                    Failures
                  </TableHead>
                  <TableHead className={`${head} text-right`}>
                    Error rate
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fallbacks.models.map((m) => (
                  <TableRow key={m.model}>
                    <TableCell className={`${cell} font-mono text-xs`}>
                      {m.model}
                    </TableCell>
                    <TableCell className={number}>{m.calls}</TableCell>
                    <TableCell className={number}>{m.failures}</TableCell>
                    <TableCell className={number}>{percent(m.rate)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>

      <Section id="frameworks" title="Frameworks, 5 topics each">
        {board.frameworks.length === 0 ? (
          <Empty>No comparison in docs/frameworks.md.</Empty>
        ) : (
          <div className="rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={head}>Framework</TableHead>
                  <TableHead className={`${head} text-right`}>
                    Time (average)
                  </TableHead>
                  <TableHead className={`${head} text-right`}>
                    Tool calls
                  </TableHead>
                  <TableHead className={`${head} text-right`}>
                    Dollars
                  </TableHead>
                  <TableHead className={`${head} text-right`}>
                    Findings
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {board.frameworks.map((f) => (
                  <TableRow key={f.framework}>
                    <TableCell className={cell}>{f.framework}</TableCell>
                    <TableCell className={number}>{f.time}</TableCell>
                    <TableCell className={number}>{f.toolCalls}</TableCell>
                    <TableCell className={number}>{f.dollars}</TableCell>
                    <TableCell className={number}>{f.findings}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>

      <Section id="fleet" title="Fleet">
        {fleet ? (
          <p className="text-sm">
            Into {fleet.base}: {fleet.merged} tasks merged in{" "}
            {fleet.hours.toFixed(1)} hours ({fleet.perHour.toFixed(1)} an hour),{" "}
            {fleet.reverts} reverted. Brief to merge: median{" "}
            {Math.round(fleet.median)} minutes, p90 {Math.round(fleet.p90)}{" "}
            minutes.
          </p>
        ) : (
          <Empty>
            No fleet numbers yet. Write them with node scripts/fleet.mjs report
            --json.
          </Empty>
        )}
      </Section>
    </>
  );
}
