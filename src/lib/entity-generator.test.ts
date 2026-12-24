import { describe, expect, it } from "vitest";

import { generate, HEADER } from "@/lib/entity-generator";
import { Entity, fromForm } from "@/lib/entity-model";

const base = {
  name: "widget",
  plural: "widgets",
  label: "Widgets",
  access: "employee",
  fields: [{ name: "title", label: "Title", type: "text", required: true }],
};

const issues = (input: unknown) => {
  const result = Entity.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.message);
};

describe("Entity", () => {
  it("accepts a small description", () => {
    expect(issues(base)).toEqual([]);
  });

  it("refuses a description with no required field", () => {
    expect(
      issues({
        ...base,
        fields: [{ name: "title", label: "T", type: "text" }],
      }),
    ).toContain("At least one field must be required.");
  });

  it("refuses names that repeat, and the names every entity has", () => {
    expect(
      issues({ ...base, fields: [...base.fields, ...base.fields] }),
    ).toContain('The field "title" appears twice.');
    expect(
      issues({
        ...base,
        fields: [...base.fields, { name: "id", label: "Id", type: "number" }],
      }),
    ).toContain("id and created_at are added to every entity.");
  });

  it("refuses a choice's default outside its options, and a text default over its max", () => {
    expect(
      issues({
        ...base,
        fields: [
          ...base.fields,
          {
            name: "size",
            label: "Size",
            type: "choice",
            options: ["s", "m"],
            default: "xl",
          },
          { name: "code", label: "Code", type: "text", max: 2, default: "abc" },
        ],
      }),
    ).toEqual([
      "\"xl\" isn't one of size's options.",
      "code's default is longer than its max.",
    ]);
  });

  it("refuses a field it can't generate, and an unknown key", () => {
    expect(
      issues({
        ...base,
        fields: [...base.fields, { name: "d", label: "D", type: "date" }],
      }),
    ).not.toEqual([]);
    expect(issues({ ...base, routes: [] })).not.toEqual([]);
  });
});

describe("generate", () => {
  const entity = Entity.parse(base);

  it("puts an employee entity under /admin and /api/admin, and marks every file", () => {
    const files = generate([entity]);

    expect(Object.keys(files).sort()).toEqual([
      "src/app/admin/widgets/page.tsx",
      "src/app/api/admin/widgets/route.test.ts",
      "src/app/api/admin/widgets/route.ts",
      "src/app/api/admin/widgets/types.ts",
      "src/lib/entities/pages.ts",
      "src/lib/entities/tables.ts",
      "src/lib/entities/widget-actions.ts",
      "src/lib/entities/widget.ts",
    ]);
    for (const text of Object.values(files))
      expect(text.startsWith(HEADER)).toBe(true);
    expect(files["src/lib/entities/pages.ts"]).toContain(
      '"href":"/admin/widgets"',
    );
  });

  it("puts a customer entity at the root, with the site header", () => {
    const files = generate([Entity.parse({ ...base, access: "customer" })]);

    expect(files).toHaveProperty("src/app/widgets/page.tsx");
    expect(files).toHaveProperty("src/app/api/widgets/route.ts");
    expect(files["src/app/widgets/page.tsx"]).toContain("<SiteHeader />");
    expect(files["src/lib/entities/pages.ts"]).toContain('"href":"/widgets"');
  });

  it("keeps the table statements in an index that imports nothing", () => {
    const tables = generate([entity])["src/lib/entities/tables.ts"];

    expect(tables).not.toMatch(/^import /m);
    expect(tables).toContain("create table if not exists widgets (");
    expect(tables).toContain("title text not null,");
    expect(tables).toContain(
      "alter table widgets add column if not exists title text`",
    );
  });

  it("fills the rows a new column finds with its default, quoted for SQL", () => {
    const tables = generate([
      Entity.parse({
        ...base,
        fields: [
          ...base.fields,
          {
            name: "size",
            label: "Size",
            type: "choice",
            options: ["s", "m"],
            default: "m",
          },
          { name: "doors", label: "Doors", type: "number", default: 2 },
          { name: "note", label: "Note", type: "text", default: "it's new" },
        ],
      }),
    ])["src/lib/entities/tables.ts"];

    expect(tables).toContain("add column if not exists size text default 'm'");
    expect(tables).toContain(
      "add column if not exists doors double precision default 2",
    );
    expect(tables).toContain(
      "add column if not exists note text default 'it''s new'",
    );
  });
});

describe("fromForm", () => {
  it("leaves out empty fields, so a default applies, and turns numbers into numbers", () => {
    const form = new FormData();
    form.set("title", "Dock");
    form.set("notes", "  ");
    form.set("doors", "4");
    form.set("bad", "x");

    expect(fromForm(form, ["doors", "bad"])).toEqual({
      title: "Dock",
      doors: 4,
      bad: NaN,
    });
  });
});
