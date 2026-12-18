import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { RequestForm } from "@/app/requests/new/_components/request-form";
import type { SubmitRequestState } from "@/lib/request-actions";

// The form's state comes from useActionState. Each test sets what it returns
// here; when it is unset, the form renders its first state, as it does live.
const action = vi.hoisted(() => ({
  state: undefined as [SubmitRequestState, () => void, boolean] | undefined,
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: (_action: unknown, initialState: SubmitRequestState) =>
      action.state ?? [initialState, () => {}, false],
  };
});

vi.mock("@/lib/request-actions", () => ({ submitRequest: vi.fn() }));

const teams = [
  { value: "operations", label: "Operations" },
  { value: "support", label: "Support" },
  { value: "finance", label: "Finance" },
];

const priorities = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
];

function render(state?: [SubmitRequestState, () => void, boolean]) {
  action.state = state;
  try {
    return renderToStaticMarkup(
      <RequestForm
        teams={teams}
        priorities={priorities}
        defaultPriority="normal"
      />,
    );
  } finally {
    action.state = undefined;
  }
}

describe("RequestForm", () => {
  const html = render();

  it("has a title input, a details textarea and native selects", () => {
    expect(html).toMatch(/<input[^>]*name="title"/);
    expect(html).toMatch(/<textarea[^>]*name="details"/);
    expect(html).toMatch(/<select[^>]*name="team"/);
    expect(html).toMatch(/<select[^>]*name="priority"/);
  });

  it("offers every team and priority by its label, with Normal selected", () => {
    for (const [value, label] of [
      ["operations", "Operations"],
      ["support", "Support"],
      ["finance", "Finance"],
      ["low", "Low"],
      ["high", "High"],
    ]) {
      expect(html).toMatch(
        new RegExp(`<option[^>]*value="${value}"[^>]*>${label}</option>`),
      );
    }
    expect(html).toMatch(
      /<option[^>]*value="normal"[^>]*selected=""[^>]*>Normal</,
    );
  });

  it("has a submit button and shows no errors at first", () => {
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Submit request/);
    expect(html).not.toContain('aria-invalid="true"');
  });

  it("marks the invalid title and shows its first error", () => {
    const invalid = render([
      {
        errors: { title: ["Add a title."] },
        values: {
          title: "",
          details: "Printer jam",
          team: "support",
          priority: "high",
        },
      },
      () => {},
      false,
    ]);
    expect(invalid).toMatch(
      /<input[^>]*aria-invalid="true"[^>]*aria-describedby="title-error"/,
    );
    expect(invalid).toMatch(/<p[^>]*id="title-error"[^>]*>Add a title\.<\/p>/);
  });

  it("keeps the typed details in the textarea", () => {
    const typed = render([
      {
        errors: { title: ["Add a title."] },
        values: {
          title: "",
          details: "Printer jam",
          team: "support",
          priority: "high",
        },
      },
      () => {},
      false,
    ]);
    expect(typed).toMatch(
      /<textarea[^>]*name="details"[^>]*>Printer jam<\/textarea>/,
    );
  });

  it("disables Submit and reads Submitting… while pending", () => {
    const pending = render([{}, () => {}, true]);
    expect(pending).toMatch(/<button[^>]*disabled=""[^>]*>Submitting…/);
    expect(pending).not.toContain(">Submit request<");
  });
});
