// Lists the variables in .env.example that are missing from process.env after
// loading .env.local. Prints names only, never values. Variables that start
// with VERCEL_ are skipped: Vercel sets them on every deployment, and
// .env.example says to leave them unset locally.
import { readFileSync } from "node:fs";

try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local: check process.env as it is.
}

const names = readFileSync(".env.example", "utf8")
  .split("\n")
  .map((line) => line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/)?.[1])
  .filter(Boolean);
const required = names.filter((name) => !name.startsWith("VERCEL_"));
const skipped = names.filter((name) => name.startsWith("VERCEL_"));
const missing = required.filter((name) => !process.env[name]);

console.log(
  missing.length
    ? `missing: ${missing.join(", ")}`
    : `all set: ${required.join(", ") || "(no required variables)"}`,
);
if (skipped.length)
  console.log(`skipped (set by Vercel): ${skipped.join(", ")}`);
