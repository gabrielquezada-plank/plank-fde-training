import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  PriorityBadge,
  RequestValueBadge,
  StatusBadge,
  TeamBadge,
} from "@/components/request-badges";
import { customer } from "@/lib/customer";

const teams = customer.teams;

const html = (node: React.ReactNode) => renderToStaticMarkup(<>{node}</>);

describe("PriorityBadge", () => {
  it.each([
    ["high", "High", "red"],
    ["normal", "Normal", "amber"],
    ["low", "Low", "emerald"],
  ] as const)("shows %s as %s in %s", (priority, label, color) => {
    const markup = html(<PriorityBadge priority={priority} />);
    expect(markup).toContain(`data-priority="${priority}"`);
    expect(markup).toContain(`bg-${color}-50`);
    expect(markup).toContain(`${label}</span>`);
  });
});

describe("TeamBadge", () => {
  it.each([
    ["operations", "Operations", "sky", "wrench"],
    ["support", "Support", "violet", "headset"],
    ["finance", "Finance", "teal", "dollar-sign"],
  ] as const)(
    "shows %s with its own color and icon",
    (team, label, color, icon) => {
      const markup = html(<TeamBadge team={team} teams={teams} />);
      expect(markup).toContain(`data-team="${team}"`);
      expect(markup).toContain(`bg-${color}-50`);
      expect(markup).toMatch(
        new RegExp(`<svg[^>]*lucide-${icon}[^>]*aria-hidden="true"`),
      );
      expect(markup).toContain(`${label}</span>`);
    },
  );
});

describe("StatusBadge", () => {
  it("names the status in text, with a decorative icon", () => {
    const markup = html(<StatusBadge status="in_progress" />);
    expect(markup).toContain('data-status="in_progress"');
    expect(markup).toContain("In Progress</span>");
    expect(markup).toMatch(/<svg[^>]*aria-hidden="true"/);
  });
});

describe("RequestValueBadge", () => {
  it("renders a priority, team or status by its label or value, ignoring case", () => {
    expect(html(<RequestValueBadge text="High" teams={teams} />)).toContain(
      'data-priority="high"',
    );
    expect(
      html(<RequestValueBadge text=" support " teams={teams} />),
    ).toContain('data-team="support"');
    expect(
      html(<RequestValueBadge text="in progress" teams={teams} />),
    ).toContain('data-status="in_progress"');
  });

  it("renders nothing for any other text", () => {
    expect(html(<RequestValueBadge text="Overdue" teams={teams} />)).toBe("");
  });
});
