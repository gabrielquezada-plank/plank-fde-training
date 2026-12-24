import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EntityState, Field } from "@/lib/entity-model";

// The state the mocked useActionState returns, set by each test.
const actionState = vi.hoisted(() => ({ current: {} as EntityState }));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useActionState: () => [actionState.current, () => {}, false],
}));

// Imported after the mock, so EntityForm gets the mocked hook.
const { EntityForm } = await import("@/components/entity-form");

const fields: Field[] = [
  { name: "name", label: "Name", type: "text", required: true, max: 120 },
  { name: "notes", label: "Notes", type: "text", multiline: true },
  { name: "doors", label: "Dock doors", type: "number", default: 2 },
  {
    name: "kind",
    label: "Kind",
    type: "choice",
    options: ["store", "office"],
    default: "store",
  },
];

const render = () =>
  renderToStaticMarkup(
    <EntityForm
      fields={fields}
      action={async () => ({})}
      submitLabel="Add the place"
    />,
  );

beforeEach(() => {
  actionState.current = {};
});

describe("EntityForm", () => {
  it("renders one labelled control per field, of the field's kind", () => {
    const html = render();
    // The opening tag of the control with this id.
    const tag = (id: string) =>
      html.match(
        new RegExp(`<(input|textarea|select)[^>]*id="entity-${id}"[^>]*>`),
      )?.[0] ?? "";

    expect(tag("name")).toMatch(/^<input/);
    for (const attr of ['name="name"', 'required=""', 'maxLength="120"'])
      expect(tag("name")).toContain(attr);
    expect(tag("notes")).toMatch(/^<textarea/);
    expect(tag("doors")).toContain('type="number"');
    expect(tag("doors")).toContain('placeholder="2"');
    expect(tag("kind")).toMatch(/^<select/);
    expect(html).toContain('<option value="store" selected="">store</option>');
    expect(html).toContain('for="entity-notes"');
    expect(html).toContain("(optional)");
    expect(html).toContain("Add the place");
  });

  it("shows the server's error, naming the field, and a save", () => {
    actionState.current = { error: "Name is required." };
    expect(render()).toContain(
      'role="alert" class="text-sm text-destructive">Name is required.',
    );
    actionState.current = { saved: true };
    expect(render()).toContain("Saved.");
  });
});
