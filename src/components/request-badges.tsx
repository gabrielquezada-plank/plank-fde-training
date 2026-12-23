import { cn } from "cn";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  BoxIcon,
  DollarSignIcon,
  HeadsetIcon,
  UsersIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { COLORS, Customer, ICONS } from "@/lib/customer";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  type WorkRequest,
} from "@/lib/request-model";

/**
 * A customer's team as a badge needs it. The teams come from the server as
 * props, since the customer's file is chosen at start and the browser can't
 * read it.
 */
export type TeamLook = Pick<
  Customer["teams"][number],
  "id" | "label" | "color" | "icon"
>;

/*
 * The badges for a request's priority, team and status, used on every page
 * that shows a request: the list, the detail page, the admin overview and
 * the generated dashboards. Each color is defined here once. Icons are
 * decorative; the text always names the value.
 */

const base = "h-6 gap-1.5 border px-2.5 text-[0.8rem]";

/** High red, Normal yellow, Low green, readable in light and dark mode. */
export const PRIORITY_STYLES: Record<WorkRequest["priority"], string> = {
  high: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300",
  normal:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300",
  low: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
};

const PRIORITY_DOT: Record<WorkRequest["priority"], string> = {
  high: "bg-red-500",
  normal: "bg-amber-500",
  low: "bg-emerald-500",
};

/** The classes and chart color for each badge color a team may take. */
const TEAM_COLORS: Record<
  (typeof COLORS)[number],
  { className: string; hex: string }
> = {
  sky: {
    className:
      "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-300",
    hex: "#0ea5e9",
  },
  violet: {
    className:
      "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-300",
    hex: "#8b5cf6",
  },
  teal: {
    className:
      "border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-900 dark:bg-teal-950 dark:text-teal-300",
    hex: "#14b8a6",
  },
  indigo: {
    className:
      "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950 dark:text-indigo-300",
    hex: "#6366f1",
  },
  pink: {
    className:
      "border-pink-200 bg-pink-50 text-pink-700 dark:border-pink-900 dark:bg-pink-950 dark:text-pink-300",
    hex: "#ec4899",
  },
};

const TEAM_ICONS: Record<(typeof ICONS)[number], LucideIcon> = {
  wrench: WrenchIcon,
  headset: HeadsetIcon,
  dollar: DollarSignIcon,
  users: UsersIcon,
  box: BoxIcon,
};

const STATUS_STYLES: Record<
  WorkRequest["status"],
  { className: string; icon: LucideIcon }
> = {
  open: {
    className:
      "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300",
    icon: CircleDotIcon,
  },
  in_progress: {
    className:
      "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-300",
    icon: CircleDashedIcon,
  },
  done: {
    className:
      "border-zinc-200 bg-zinc-100 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400",
    icon: CircleCheckIcon,
  },
};

export function PriorityBadge({
  priority,
}: {
  priority: WorkRequest["priority"];
}) {
  return (
    <Badge
      data-priority={priority}
      className={cn(base, PRIORITY_STYLES[priority])}
    >
      <span
        aria-hidden
        className={cn("size-1.5 rounded-full", PRIORITY_DOT[priority])}
      />
      {PRIORITY_LABELS[priority]}
    </Badge>
  );
}

/** A team's badge in its own color and icon; a team the list lacks shows plain. */
export function TeamBadge({
  team,
  teams,
}: {
  team: WorkRequest["team"];
  teams: readonly TeamLook[];
}) {
  const look = teams.find((t) => t.id === team);
  const Icon = look ? TEAM_ICONS[look.icon] : undefined;
  return (
    <Badge
      data-team={team}
      className={cn(base, look && TEAM_COLORS[look.color].className)}
    >
      {Icon && <Icon aria-hidden />}
      {look?.label ?? team}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: WorkRequest["status"] }) {
  const { className, icon: Icon } = STATUS_STYLES[status];
  return (
    <Badge data-status={status} className={cn(base, className)}>
      <Icon aria-hidden />
      {STATUS_LABELS[status]}
    </Badge>
  );
}

const byLabel = (labels: Record<string, string>) =>
  new Map(
    Object.entries(labels).flatMap(([value, label]) => [
      [label.toLowerCase(), value],
      [value.toLowerCase(), value],
    ]),
  );
const PRIORITY_BY_LABEL = byLabel(PRIORITY_LABELS);
const STATUS_BY_LABEL = byLabel(STATUS_LABELS);
const teamsByLabel = (teams: readonly TeamLook[]) =>
  byLabel(Object.fromEntries(teams.map((t) => [t.id, t.label])));

/**
 * The shared badge for a text that names a priority, team or status (such as
 * "High", "Support" or "In progress"), so a generated page shows them the
 * same as the rest of WorkBot. Undefined for any other text.
 */
export function RequestValueBadge({
  text,
  teams,
}: {
  text: string;
  teams: readonly TeamLook[];
}) {
  const key = text.trim().toLowerCase();
  const priority = PRIORITY_BY_LABEL.get(key);
  if (priority)
    return <PriorityBadge priority={priority as WorkRequest["priority"]} />;
  const team = teamsByLabel(teams).get(key);
  if (team) return <TeamBadge team={team} teams={teams} />;
  const status = STATUS_BY_LABEL.get(key);
  if (status) return <StatusBadge status={status as WorkRequest["status"]} />;
  return undefined;
}

/** Whether a text names a priority, team or status. */
export function isRequestValue(
  text: string,
  teams: readonly TeamLook[],
): boolean {
  const key = text.trim().toLowerCase();
  return (
    PRIORITY_BY_LABEL.has(key) ||
    teamsByLabel(teams).has(key) ||
    STATUS_BY_LABEL.has(key)
  );
}

/**
 * The chart color for a priority, team or status, matching its badge, so a
 * generated chart of requests reads like the request pages. Undefined for any
 * other label.
 */
const VALUE_COLORS: Record<string, string> = {
  high: "#ef4444",
  normal: "#f59e0b",
  low: "#10b981",
  open: "#3b82f6",
  in_progress: "#f97316",
  done: "#a1a1aa",
};

export function requestValueColor(
  text: string,
  teams: readonly TeamLook[],
): string | undefined {
  const key = text.trim().toLowerCase();
  const priority = PRIORITY_BY_LABEL.get(key);
  if (priority) return VALUE_COLORS[priority];
  const team = teams.find((t) => t.id === teamsByLabel(teams).get(key));
  if (team) return TEAM_COLORS[team.color].hex;
  const status = STATUS_BY_LABEL.get(key);
  return status && VALUE_COLORS[status];
}
