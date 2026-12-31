import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { EventTables } from "@/app/admin/jobs/_components/events";

vi.mock("@/lib/event-actions", () => ({ dispatchEvents: vi.fn() }));

it("shows where each consumer is, and the events without their data", () => {
  const html = renderToStaticMarkup(
    <EventTables
      consumers={[
        { consumer: "notifications", readTo: "41", behind: 0, failures: 0 },
        { consumer: "analytics", readTo: null, behind: 7, failures: 2 },
      ]}
      events={[
        {
          tx: "9",
          id: "41",
          topic: "request.created",
          version: 1,
          data: { visitor: "someone" },
          createdAt: new Date("2026-12-31T09:05:00Z"),
        },
      ]}
    />,
  );
  for (const text of ["Event 41", "Nothing yet", ">7<", ">2<", "Dispatch now"])
    expect(html).toContain(text);
  expect(html).toContain("31 Dec, 09:05");
  expect(html).not.toContain("someone");
});
