import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { freshness } from "@/lib/freshness";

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
 * pull's, and what the nightly reconciliation found. The fourth column is
 * kept for the page cache.
 */
export async function Freshness() {
  const f = await freshness();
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
