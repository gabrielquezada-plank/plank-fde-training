/**
 * Writes a made-up export of 50,000 orders, and times readSheet on it:
 *
 *   pnpm exec tsx scripts/sales-export.ts <file.xlsx>
 */
import { writeFileSync } from "node:fs";

import { salesExport } from "@/lib/fixtures/xlsx";
import { readSheet, reconciles } from "@/lib/sheets";

const path = process.argv[2];
if (!path) {
  console.error("Usage: pnpm exec tsx scripts/sales-export.ts <file.xlsx>");
  process.exit(1);
}
const bytes = salesExport(50_000);
writeFileSync(path, bytes);
const times = Array.from({ length: 5 }, () => {
  const start = performance.now();
  readSheet(bytes);
  return Math.round(performance.now() - start);
}).sort((a, b) => a - b);
const { columns, rows, totals } = readSheet(bytes);
console.log(
  `${path}: ${(bytes.length / 1024 / 1024).toFixed(1)} MB, ${rows.length} rows`,
);
console.log(columns.map(({ name, type }) => `${name} ${type}`).join(", "));
for (const total of totals ?? []) {
  console.log(
    `${total.column}: ${total.stated} stated, ${total.sum} summed, ${reconciles(total) ? "reconciles" : "off"}`,
  );
}
console.log(`Read in ${times[2]} ms (median of 5; ${times[0]} to ${times[4]})`);
