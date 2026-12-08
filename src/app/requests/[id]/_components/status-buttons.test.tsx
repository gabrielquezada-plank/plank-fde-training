import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { StatusButtons } from "@/app/requests/[id]/_components/status-buttons";
import { STATUSES } from "@/lib/requests";

const id = "6f1c2b8e-3a4d-4e5f-9a6b-7c8d9e0f1a2b";
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*value="([^"]+)"[^>]*>([^<]+)</g)].map(
    ([, value, label]) => ({ value, label }),
  );

describe("StatusButtons", () => {
  it.each(STATUSES)(
    "shows one button for each status other than %s",
    (status) => {
      const html = renderToStaticMarkup(
        <StatusButtons id={id} status={status} />,
      );
      const shown = buttons(html).map((b) => b.value);
      expect(shown).toEqual(STATUSES.filter((s) => s !== status));
    },
  );

  it("labels each button and has it submit its status in one form", () => {
    const html = renderToStaticMarkup(<StatusButtons id={id} status="open" />);
    expect(buttons(html)).toEqual([
      { value: "in_progress", label: "In Progress" },
      { value: "done", label: "Done" },
    ]);
    expect(html.match(/<form/g)).toHaveLength(1);
    expect(
      html.match(/<button[^>]*type="submit"[^>]*name="status"/g),
    ).toHaveLength(2);
  });
});
