import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// "18 November 2026" -> a UTC timestamp for that calendar day.
function parseDay(text: string): number {
  const match = /^(\d{1,2}) (\w+) (\d{4})$/.exec(text.trim());
  if (!match) throw new Error(`not a date: ${text}`);
  const month = MONTHS.indexOf(match[2]);
  if (month < 0) throw new Error(`not a month: ${match[2]}`);
  return Date.UTC(Number(match[3]), month, Number(match[1]));
}

const DAY = 24 * 60 * 60 * 1000;
const email = readFileSync(
  new URL("./documents/email-4.txt", import.meta.url),
  "utf8",
);

function field(pattern: RegExp, label: string): string {
  const match = pattern.exec(email);
  if (!match) throw new Error(`email-4.txt has no ${label}`);
  return match[1];
}

describe("email-4.txt dates", () => {
  const dateHeader = parseDay(field(/^Date: (.+)$/m, "Date: header"));
  const issued = parseDay(
    field(/issued on (\d{1,2} \w+ \d{4})/, "'issued on' date"),
  );
  const daysPastDue = Number(field(/(\d+) days past due/, "days past due"));
  const tomorrow = field(/tomorrow, (\d{1,2} \w+)/, "'tomorrow' date");
  const year = new Date(dateHeader).getUTCFullYear();

  it("issue date plus days past due equals the Date header", () => {
    expect(issued + daysPastDue * DAY).toBe(dateHeader);
  });

  it('"tomorrow" is the day after the Date header', () => {
    expect(parseDay(`${tomorrow} ${year}`)).toBe(dateHeader + DAY);
  });

  it("subject still reads as the 15-day reminder", () => {
    expect(email).toContain(
      "Subject: Reminder: invoice BW-0912 is 15 days past due",
    );
  });
});
