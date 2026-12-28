import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cacheSummary } from "@/lib/cache";
import { freshness } from "@/lib/freshness";
import { requireUser } from "@/lib/auth";

/** A lag in seconds as people read it: 2 s, 80 s, 14 min, 3 h. */
export function lag(seconds: number | null): string {
  if (seconds === null) return "—";
  if (seconds < 120) return `${Math.round(seconds)} s`;
  if (seconds < 7200) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * How fresh the copy is: its size, the median lag by webhook beside the
 * pull's, what the nightly reconciliation found, and how the page cache
 * did: a hit or a stale read is served from the cache.
 */
export async function Freshness() {
  await requireUser("viewer");
  const [f, c] = await Promise.all([freshness(), cacheSummary()]);
  const served = c.hits + c.stale;
  const cards = [
    {
      title: "The copy",
      value: plural(f.tickets, "ticket"),
      detail: `${plural(f.contacts, "contact")}, from GitHub, requests and documents.`,
    },
    {
      title: "Median lag",
      value: `${lag(f.webhook)} by webhook`,
      detail: `${lag(f.pull)} by pull. Last 7 days: ${plural(f.webhooks, "delivery", "deliveries")}, ${plural(f.pulls, "pulled change")}.`,
    },
    {
      title: "Reconciliation",
      value: `${f.missed} missed, ${f.gone} gone`,
      detail: "What the full pull fixed in the last day.",
    },
    {
      title: "Page cache",
      value:
        c.reads === 0
          ? "No reads"
          : `${Math.round((served / c.reads) * 100)}% from cache`,
      detail: `Last 7 days: ${plural(c.reads, "read")}, ${plural(c.hits, "hit")}, ${c.stale} stale, ${plural(c.misses, "miss", "misses")}. Median age served ${lag(c.age)}.`,
    },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => (
        <Card key={card.title}>
          <CardHeader>
            <CardDescription>{card.title}</CardDescription>
            <CardTitle className="text-2xl">{card.value}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {card.detail}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
