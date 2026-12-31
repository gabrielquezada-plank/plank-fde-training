/*
 * The load test of the document queue (pnpm load): who sends what, and what
 * the run came to. A noisy sender goes first, with a third of its documents
 * broken, and 4 others follow with a few each.
 */

export type Sender = { name: string; good: number; broken: number };

/** The senders at full size, 500 documents, or at a share of it. */
export function plan(scale = 1): Sender[] {
  const part = (count: number) => Math.max(1, Math.round(count * scale));
  return [
    { name: "noisy", good: part(200), broken: part(100) },
    ...["a", "b", "c", "d"].map((name) => ({
      name,
      good: part(50),
      broken: 0,
    })),
  ];
}

/** An invoice's text, different for each number. */
export function invoice(n: number): string {
  const [pallets, freight] = [10 + (n % 30), 45 + (n % 7) * 5];
  const total = (pallets * 12 + freight).toFixed(2);
  return `INVOICE
Meridian Pallets LLC, 88 Quarry Road, Reno, NV 89501
Invoice number: MP-${1000 + n}
Issued: 2026-12-01
Due: 2026-12-31
Currency: USD
Heat-treated pallet, 48x40: ${pallets} x 12.00 = ${(pallets * 12).toFixed(2)}
Freight: 1 x ${freight.toFixed(2)} = ${freight.toFixed(2)}
Subtotal: ${total}
Tax: 0.00
Total: ${total}
Terms: Net 30`;
}

/** What the database says of one document once the run is over. */
export type Outcome = {
  sender: string;
  broken: boolean;
  status: string;
  /** From the row's creation to its last change, so its wait counts. */
  seconds: number;
  /** The dead letters it left. */
  letters: number;
};

/** Read, for the queue: a person's review comes after it. */
const READ = new Set(["stored", "awaiting_review"]);
export const isDone = (status: string) =>
  READ.has(status) || status === "failed";

/** The value that `share` of the sorted list is at or under (nearest rank). */
export function percentile(values: number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? NaN;
}

/** The table of a run, and everything in it that is not as it should be. */
export function tally(
  senders: Sender[],
  outcomes: Outcome[],
): { table: string; problems: string[] } {
  const problems: string[] = [];
  const last = new Map<string, number>();
  const rows = senders.map(({ name, good, broken }) => {
    const mine = outcomes.filter(({ sender }) => sender === name);
    const done = mine.filter(({ status }) => isDone(status));
    const count = (status: string) =>
      mine.filter((outcome) => outcome.status === status).length;
    const times = done.map(({ seconds }) => seconds);
    last.set(name, Math.max(...times));

    const expect = (wrong: number, what: string) => {
      if (wrong > 0) problems.push(`${name}: ${wrong} ${what}`);
    };
    expect(good + broken - mine.length, "lost");
    expect(mine.length - done.length, "unfinished");
    expect(
      done.filter((d) => !d.broken && d.status === "failed").length,
      "good documents failed",
    );
    expect(
      done.filter((d) => d.broken && d.status !== "failed").length,
      "broken documents were read",
    );
    expect(
      done.filter((d) => d.letters !== (d.broken ? 1 : 0)).length,
      "documents without exactly the dead letters they should have",
    );
    return [
      name,
      good + broken,
      count("stored"),
      count("awaiting_review"),
      count("failed"),
      mine.reduce((sum, { letters }) => sum + letters, 0),
      ...[percentile(times, 0.5), percentile(times, 0.95), Math.max(...times)] //
        .map((seconds) => (times.length ? seconds.toFixed(1) : "—")),
    ];
  });
  const [noisy, ...others] = senders;
  for (const { name } of others) {
    if (last.get(name)! >= last.get(noisy.name)!) {
      problems.push(`${name}: waited as long as the noisy sender's backlog`);
    }
  }
  const header = [
    ...["Sender", "Sent", "Stored", "For review", "Failed", "Dead letters"],
    ...["p50 s", "p95 s", "Last s"],
  ];
  return {
    table: [header, header.map(() => "---"), ...rows]
      .map((cells) => `| ${cells.join(" | ")} |`)
      .join("\n"),
    problems,
  };
}
