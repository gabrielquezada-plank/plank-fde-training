"use client";

import {
  ActionProvider,
  createStateStore,
  defineRegistry,
  JSONUIProvider,
  Renderer,
  useBoundProp,
  useStateStore,
  type Spec,
} from "@json-render/react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  isRequestValue,
  RequestValueBadge,
  requestValueColor,
  type TeamLook,
} from "@/components/request-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { catalogFor } from "@/lib/catalog";
import { submitRequest } from "@/lib/submit-request";
import { cn } from "cn";

/*
 * The renderer for generated pages: one React component per catalog entry,
 * built from the shadcn primitives. defineRegistry is typed by the catalog,
 * so tsc fails when a component is added to one without the other.
 *
 * Elements can arrive before the state they read, and json-render keeps an
 * element that threw hidden until the element itself changes, so every list
 * prop defaults to [] and nothing here throws on a missing value.
 */

type Tone = "info" | "success" | "warning" | "danger" | null | undefined;

const toneClass = (tone: Tone) =>
  (tone &&
    {
      info: "border-transparent bg-sky-500/10 text-sky-700 dark:text-sky-300",
      success:
        "border-transparent bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
      warning:
        "border-transparent bg-amber-500/15 text-amber-800 dark:text-amber-300",
      danger: "border-transparent bg-destructive/10 text-destructive",
    }[tone]) ||
  undefined;

/** Colors for labels that aren't a priority, team or status. */
const CHART_COLORS = [
  "#6366f1",
  "#0ea5e9",
  "#14b8a6",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
];

/**
 * A point's color: its badge's color for a priority, team or status, so the
 * chart matches the request pages, otherwise the next color in the palette.
 */
function useColorOf() {
  const teams = useContext(Teams);
  return (label: string, i: number) =>
    requestValueColor(label, teams) ?? CHART_COLORS[i % CHART_COLORS.length];
}

/**
 * The customer's teams, from the server through GeneratedUI's props, so a
 * team's name gets its badge: the browser can't read the customer's file.
 */
const Teams = createContext<readonly TeamLook[]>([]);

/** A text that names a priority, team or status as its badge, else fallback. */
function ValueBadge({ text, fallback }: { text: string; fallback: ReactNode }) {
  const teams = useContext(Teams);
  return isRequestValue(text, teams) ? (
    <RequestValueBadge text={text} teams={teams} />
  ) : (
    fallback
  );
}

/** A chart label: the shared badge for a known value, otherwise text. */
function PointLabel({ label }: { label: string }) {
  return (
    <ValueBadge
      text={label}
      fallback={<span className="truncate text-muted-foreground">{label}</span>}
    />
  );
}

type Point = { label: string; value: number };

const format = (value: number, unit?: string | null) =>
  `${value.toLocaleString("en-US")}${unit ? ` ${unit}` : ""}`;

/** A labeled control; `children` gets the id that links the label to it. */
function Field({
  label,
  children,
}: {
  label: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
    </div>
  );
}

function BarChart({
  data = [],
  unit,
}: {
  data?: Point[];
  unit?: string | null;
}) {
  const colorOf = useColorOf();
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="grid gap-3.5" role="list">
      {data.map((d, i) => (
        <div
          key={d.label}
          role="listitem"
          className="grid grid-cols-[8.5rem_1fr_3rem] items-center gap-3 text-sm"
        >
          <PointLabel label={d.label} />
          <div className="h-3 rounded-full bg-muted">
            <div
              className="h-full rounded-full"
              style={{
                width: `${(d.value / max) * 100}%`,
                background: colorOf(d.label, i),
              }}
            />
          </div>
          <span className="text-right font-medium tabular-nums">
            {format(d.value, unit)}
          </span>
        </div>
      ))}
    </div>
  );
}

function LineChart({
  data = [],
  unit,
}: {
  data?: Point[];
  unit?: string | null;
}) {
  if (data.length === 0) return null;
  const max = Math.max(1, ...data.map((d) => d.value));
  const x = (i: number) =>
    data.length === 1 ? 50 : (i / (data.length - 1)) * 100;
  const y = (v: number) => 38 - (v / max) * 34;
  const points = data.map((d, i) => `${x(i)},${y(d.value)}`).join(" ");
  return (
    <figure className="grid gap-2">
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-40 w-full overflow-visible"
        role="img"
        aria-label={data
          .map((d) => `${d.label}: ${format(d.value, unit)}`)
          .join(", ")}
      >
        <polyline
          points={points}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <figcaption className="flex justify-between text-xs text-muted-foreground">
        <span>{data[0].label}</span>
        <span>{data.at(-1)?.label}</span>
      </figcaption>
    </figure>
  );
}

function PieChart({ data = [] }: { data?: Point[] }) {
  const colorOf = useColorOf();
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const circumference = 2 * Math.PI * 15.915;
  let offset = 0;
  return (
    <div className="flex items-center gap-6">
      <svg
        viewBox="0 0 42 42"
        className="size-32 -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="21"
          cy="21"
          r="15.915"
          fill="none"
          stroke="var(--muted)"
          strokeWidth="6"
        />
        {total > 0 &&
          data.map((d, i) => {
            const length = (d.value / total) * circumference;
            const slice = (
              <circle
                key={d.label}
                cx="21"
                cy="21"
                r="15.915"
                fill="none"
                stroke={colorOf(d.label, i)}
                strokeWidth="6"
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={-offset}
              />
            );
            offset += length;
            return slice;
          })}
      </svg>
      <ul className="grid gap-2 text-sm">
        {data.map((d, i) => (
          <li key={d.label} className="flex items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: colorOf(d.label, i) }}
            />
            <PointLabel label={d.label} />
            <span className="font-medium tabular-nums">{format(d.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const { registry } = defineRegistry(catalogFor(), {
  components: {
    Page: ({ props, children }) => (
      <section className="grid gap-6">
        <header className="grid gap-1">
          <h2 className="text-2xl font-bold tracking-tight">{props.title}</h2>
          {props.description && (
            <p className="text-muted-foreground">{props.description}</p>
          )}
        </header>
        {children}
      </section>
    ),
    Stack: ({ props, children }) => (
      <div
        className={cn(
          "flex",
          props.direction === "horizontal"
            ? "flex-row flex-wrap items-center"
            : "flex-col",
          { sm: "gap-2", md: "gap-4", lg: "gap-6" }[props.gap ?? "md"],
        )}
      >
        {children}
      </div>
    ),
    Grid: ({ props, children }) => (
      <div
        className={cn(
          "grid gap-6",
          {
            2: "sm:grid-cols-2",
            3: "sm:grid-cols-2 lg:grid-cols-3",
            4: "sm:grid-cols-2 lg:grid-cols-4",
          }[props.columns] ?? "sm:grid-cols-2",
        )}
      >
        {children}
      </div>
    ),
    Card: ({ props, children }) => (
      <Card>
        {(props.title || props.description) && (
          <CardHeader>
            {props.title && <CardTitle>{props.title}</CardTitle>}
            {props.description && (
              <CardDescription>{props.description}</CardDescription>
            )}
          </CardHeader>
        )}
        <CardContent className="grid gap-4">{children}</CardContent>
      </Card>
    ),

    Heading: ({ props }) =>
      props.level === "h3" ? (
        <h3 className="text-base font-semibold">{props.text}</h3>
      ) : (
        <h2 className="text-lg font-semibold">{props.text}</h2>
      ),
    Text: ({ props }) => (
      <p className={cn("text-sm", props.muted && "text-muted-foreground")}>
        {props.text}
      </p>
    ),

    Metric: ({ props }) => (
      <Card>
        <CardContent className="grid gap-1">
          <p className="text-sm text-muted-foreground">{props.label}</p>
          <p className="text-3xl font-bold tabular-nums">
            {typeof props.value === "number"
              ? props.value.toLocaleString("en-US")
              : props.value}
          </p>
          {props.detail && (
            <p className="text-xs text-muted-foreground">{props.detail}</p>
          )}
        </CardContent>
      </Card>
    ),
    Progress: ({ props }) => (
      <div className="grid gap-1.5">
        <div className="flex justify-between text-sm">
          <span>{props.label}</span>
          <span className="tabular-nums text-muted-foreground">
            {Math.round(props.value ?? 0)}%
          </span>
        </div>
        <Progress value={props.value ?? 0} />
      </div>
    ),

    // A priority, team or status gets WorkBot's own badge, so it looks the
    // same as on every other page; any other text takes the model's tone.
    Badge: ({ props }) => (
      <ValueBadge
        text={props.text}
        fallback={
          <Badge variant="outline" className={toneClass(props.tone)}>
            {props.text}
          </Badge>
        }
      />
    ),
    Alert: ({ props }) => (
      <Alert className={toneClass(props.tone)}>
        <AlertTitle>{props.title}</AlertTitle>
        {props.description && (
          <AlertDescription>{props.description}</AlertDescription>
        )}
      </Alert>
    ),

    Table: ({ props }) => {
      const columns = props.columns ?? [];
      const rows = props.rows ?? [];
      // Styled like the request list: a white card, a tinted header row,
      // and a priority, team or status cell shown as its badge.
      return (
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow className="hover:bg-transparent">
                {columns.map((c) => (
                  <TableHead
                    key={c.key}
                    className="h-11 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
                  >
                    {c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={Math.max(1, columns.length)}
                    className="text-center text-muted-foreground"
                  >
                    {props.emptyText ?? "Nothing to show."}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row, i) => (
                  <TableRow key={i} className="h-13">
                    {columns.map((c) => {
                      const cell = row?.[c.key] ?? "";
                      return (
                        <TableCell key={c.key} className="px-3">
                          {typeof cell === "string" ? (
                            <ValueBadge text={cell} fallback={cell} />
                          ) : (
                            cell
                          )}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      );
    },
    BarChart: ({ props }) => <BarChart data={props.data} unit={props.unit} />,
    LineChart: ({ props }) => <LineChart data={props.data} unit={props.unit} />,
    PieChart: ({ props }) => <PieChart data={props.data} />,
    Timeline: ({ props }) => (
      <ol className="grid gap-4 border-l pl-4">
        {(props.items ?? []).map((item, i) => (
          <li key={i} className="relative grid gap-0.5">
            <span className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full bg-primary" />
            <time className="text-xs text-muted-foreground">{item.date}</time>
            <p className="text-sm font-medium">{item.title}</p>
            {item.description && (
              <p className="text-sm text-muted-foreground">
                {item.description}
              </p>
            )}
          </li>
        ))}
      </ol>
    ),
    Tabs: function GeneratedTabs({ props, bindings }) {
      const tabs = props.tabs ?? [];
      const [value, setValue] = useBoundProp(
        props.value ?? undefined,
        bindings?.value,
      );
      return (
        <Tabs
          value={value ?? tabs[0]?.value ?? ""}
          onValueChange={(next) => setValue(String(next))}
        >
          <TabsList>
            {tabs.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      );
    },

    Form: ({ props, children }) => (
      <form className="grid gap-4" onSubmit={(e) => e.preventDefault()}>
        {props.title && (
          <h3 className="text-base font-semibold">{props.title}</h3>
        )}
        {children}
      </form>
    ),
    Input: function GeneratedInput({ props, bindings }) {
      const [value, setValue] = useBoundProp(
        props.value ?? undefined,
        bindings?.value,
      );
      return (
        <Field label={props.label}>
          {(id) => (
            <Input
              id={id}
              value={value ?? ""}
              placeholder={props.placeholder ?? undefined}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </Field>
      );
    },
    Textarea: function GeneratedTextarea({ props, bindings }) {
      const [value, setValue] = useBoundProp(
        props.value ?? undefined,
        bindings?.value,
      );
      return (
        <Field label={props.label}>
          {(id) => (
            <Textarea
              id={id}
              value={value ?? ""}
              placeholder={props.placeholder ?? undefined}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </Field>
      );
    },
    Select: function GeneratedSelect({ props, bindings }) {
      const options = props.options ?? [];
      const [value, setValue] = useBoundProp(
        props.value ?? undefined,
        bindings?.value,
      );
      return (
        <Field label={props.label}>
          {(id) => (
            <NativeSelect
              id={id}
              className="w-full"
              value={value ?? ""}
              onChange={(e) => setValue(e.target.value)}
            >
              <NativeSelectOption value="" disabled>
                Choose…
              </NativeSelectOption>
              {options.map((o) => (
                <NativeSelectOption key={o.value} value={o.value}>
                  {o.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
        </Field>
      );
    },
    Checkbox: function GeneratedCheckbox({ props, bindings }) {
      const [checked, setChecked] = useBoundProp(
        props.checked ?? undefined,
        bindings?.checked,
      );
      return (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={checked ?? false}
            onChange={(e) => setChecked(e.target.checked)}
          />
          {props.label}
        </label>
      );
    },
    Button: ({ props, emit }) => (
      <Button
        type="button"
        variant={props.variant === "secondary" ? "outline" : "default"}
        className="w-fit"
        onClick={() => emit("press")}
      >
        {props.label}
      </Button>
    ),
  },
  actions: {
    // The live handler is in Actions below, which owns the page's store;
    // this one serves executeAction outside the provider.
    submit_request: async (params, setState) => {
      const submission = await submitRequest(params);
      setState((prev) => ({ ...prev, submission }));
    },
  },
});

/**
 * Builds the page's action handlers from its state store and hands them to
 * ActionProvider. Handlers need the store, which exists only inside the
 * provider, so this sits between JSONUIProvider and the Renderer.
 * submit_request writes its outcome to /submission for the page to show.
 */
function Actions({ children }: { children: ReactNode }) {
  const { set } = useStateStore();
  const handlers = useMemo(
    () => ({
      submit_request: async (params: Record<string, unknown>) => {
        set("/submission", { status: "pending", message: "Filing…" });
        set("/submission", await submitRequest(params));
      },
    }),
    [set],
  );
  return <ActionProvider handlers={handlers}>{children}</ActionProvider>;
}

/** JSON Pointer updates for every top-level key of the spec's state, cloned. */
const stateUpdates = (state: Record<string, unknown> | undefined) =>
  Object.fromEntries(
    Object.entries(structuredClone(state ?? {})).map(([key, value]) => [
      `/${key}`,
      value,
    ]),
  );

/**
 * Draws a spec, complete or still streaming. It owns its state store: the
 * provider's own store would miss a patch that changes an array in place, so
 * on every spec change a clone of the spec's state is copied in, and state
 * that streams in after the element reading it still shows up.
 */
export function GeneratedUI({
  spec,
  loading = false,
  teams,
}: {
  spec: Spec | null;
  loading?: boolean;
  /** The customer's teams, so their names show as badges. */
  teams: readonly TeamLook[];
}) {
  const [store] = useState(() =>
    createStateStore(structuredClone(spec?.state ?? {})),
  );

  useEffect(() => {
    if (spec?.state) store.update(stateUpdates(spec.state));
  }, [spec, store]);

  return (
    <Teams.Provider value={teams}>
      <JSONUIProvider registry={registry} store={store}>
        <Actions>
          <Renderer spec={spec} registry={registry} loading={loading} />
        </Actions>
      </JSONUIProvider>
    </Teams.Provider>
  );
}
