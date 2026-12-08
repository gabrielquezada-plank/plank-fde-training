import { Children, isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { StatusButtons } from "@/app/requests/[id]/_components/status-buttons";
import { setStatus } from "@/lib/request-actions";
import { STATUSES } from "@/lib/request-model";

// Record what each button's action is called with instead of changing data.
vi.mock("@/lib/request-actions", () => ({ setStatus: vi.fn() }));

const id = "6f1c2b8e-3a4d-4e5f-9a6b-7c8d9e0f1a2b";

type ButtonProps = { formAction: (data: FormData) => unknown };

/** The submit buttons StatusButtons returns, as elements, in order. */
function buttons(status: (typeof STATUSES)[number]) {
  const form = StatusButtons({ id, status }) as ReactElement<{
    children: React.ReactNode;
  }>;
  return Children.toArray(form.props.children)
    .flat()
    .filter(
      (child): child is ReactElement<ButtonProps> =>
        isValidElement(child) && "formAction" in (child.props as object),
    );
}

describe("StatusButtons", () => {
  it.each(STATUSES)(
    "shows one button for each status other than %s, each sending its own status",
    async (status) => {
      vi.mocked(setStatus).mockClear();
      for (const button of buttons(status)) {
        await button.props.formAction(new FormData());
      }
      expect(vi.mocked(setStatus).mock.calls.map((call) => call[1])).toEqual(
        STATUSES.filter((s) => s !== status),
      );
      for (const call of vi.mocked(setStatus).mock.calls) {
        expect(call[0]).toBe(id);
      }
    },
  );

  it("labels each button, all inside one form", () => {
    const html = renderToStaticMarkup(<StatusButtons id={id} status="open" />);
    const labels = [...html.matchAll(/<button[^>]*>([^<]+)</g)].map(
      ([, label]) => label,
    );
    expect(labels).toEqual(["In Progress", "Done"]);
    expect(html.match(/<form/g)).toHaveLength(1);
  });
});
