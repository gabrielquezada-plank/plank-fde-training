import type { Entity, Field } from "@/lib/entity-model";

/**
 * Turns entity descriptions into files, as template strings: per entity, a
 * module with its schemas and queries, a form action, an API route with its
 * types and test, and a page; and 2 indexes the hand-written code imports,
 * the tables (for src/lib/schema.ts) and the pages (for the navigation).
 * The irregular parts live here, so a description stays declarative. Paths
 * are relative to the repository; pnpm generate formats and writes them.
 */

/** How every generated file starts; pnpm generate --check finds them by it. */
export const HEADER = "// Generated from content/entities/";

const header = (source: string) =>
  `${HEADER}${source} by pnpm generate. Don't edit.\n`;

const pascal = (name: string) => name[0].toUpperCase() + name.slice(1);
const q = (value: unknown) => JSON.stringify(value);

/** Where an entity's page and API live: employees' under /admin. */
function places(entity: Entity) {
  const admin = entity.access === "employee";
  return {
    href: admin ? `/admin/${entity.plural}` : `/${entity.plural}`,
    page: admin
      ? `src/app/admin/${entity.plural}/page.tsx`
      : `src/app/${entity.plural}/page.tsx`,
    api: admin
      ? `src/app/api/admin/${entity.plural}`
      : `src/app/api/${entity.plural}`,
    url: admin ? `/api/admin/${entity.plural}` : `/api/${entity.plural}`,
  };
}

const optional = (field: Field) =>
  !field.required && field.default === undefined;

/** The Zod schema a field's input is checked with; every message names it. */
function inputSchema(field: Field): string {
  const missing = `${field.label} is required.`;
  const error = (wrong: string) =>
    `{ error: (issue) => issue.input === undefined ? ${q(missing)} : ${q(wrong)} }`;
  let schema: string;
  if (field.type === "text") {
    schema = `z.string(${error(`${field.label} must be text.`)}).trim()`;
    if (field.required) schema += `.min(1, ${q(missing)})`;
    if (field.max)
      schema += `.max(${field.max}, ${q(`${field.label} is at most ${field.max} characters.`)})`;
  } else if (field.type === "number") {
    schema = `z.number(${error(`${field.label} must be a number.`)})`;
  } else {
    schema = `z.enum(${q(field.options)}, ${error(`${field.label} must be one of: ${field.options.join(", ")}.`)})`;
  }
  if (field.default !== undefined)
    return `${schema}.default(${q(field.default)})`;
  return field.required ? schema : `${schema}.optional()`;
}

/** The Zod schema a stored field is read with. */
function rowSchema(field: Field): string {
  const schema =
    field.type === "text"
      ? "z.string()"
      : field.type === "number"
        ? "z.number()"
        : `z.enum(${q(field.options)})`;
  return optional(field) ? `${schema}.nullable()` : schema;
}

/** A field's default as SQL, for the rows a new column finds. */
const sqlDefault = (f: Field) =>
  f.default === undefined
    ? ""
    : typeof f.default === "number"
      ? ` default ${f.default}`
      : ` default '${f.default.replace(/'/g, "''")}'`;

const column = (f: Field) =>
  `${f.name} ${f.type === "number" ? "double precision" : "text"}`;

/**
 * An entity's statements: the table, then one add column per field, so a
 * field added to a description reaches a database that already has the
 * table. A field with a default fills the rows already there with it; a
 * required field without one would leave them null, which the read refuses,
 * so a field added to an entity with rows needs a default (docs/config.md).
 */
function tables(entity: Entity): string[] {
  const create = [
    `create table if not exists ${entity.plural} (`,
    "    id uuid primary key default gen_random_uuid(),",
    ...entity.fields.map(
      (f) => `    ${column(f)}${optional(f) ? "" : " not null"},`,
    ),
    "    created_at timestamptz not null default now()",
    "  )",
  ].join("\n");
  return [
    create,
    ...entity.fields.map(
      (f) =>
        `alter table ${entity.plural} add column if not exists ${column(f)}${sqlDefault(f)}`,
    ),
  ];
}

function moduleFile(entity: Entity): string {
  const Name = pascal(entity.name);
  const Plural = pascal(entity.plural);
  const names = entity.fields.map((f) => f.name);
  const values = entity.fields.map((f) =>
    optional(f) ? `input.${f.name} ?? null` : `input.${f.name}`,
  );
  return `${header(`${entity.name}.json`)}
import { io } from "next/cache";
import { z } from "zod";

import { query } from "@/lib/db";

/** A new ${entity.name}: what the form and the API accept. */
export const ${Name}Input = z.object({
${entity.fields.map((f) => `  ${f.name}: ${inputSchema(f)},`).join("\n")}
});
export type ${Name}Input = z.input<typeof ${Name}Input>;

/** A stored ${entity.name}. */
export const ${Name} = z.object({
  id: z.string(),
${entity.fields.map((f) => `  ${f.name}: ${rowSchema(f)},`).join("\n")}
  created_at: z
    .union([z.string(), z.date()])
    .transform((value) => new Date(value).toISOString()),
});
export type ${Name} = z.infer<typeof ${Name}>;

/** Stores a ${entity.name} after checking it, and returns it as stored. */
export async function create${Name}(raw: ${Name}Input): Promise<${Name}> {
  const input = ${Name}Input.parse(raw);
  const rows = await query(
    ${q(`insert into ${entity.plural} (${names.join(", ")}) values (${names.map((_, i) => `$${i + 1}`).join(", ")}) returning *`)},
    [${values.join(", ")}],
  );
  return ${Name}.parse(rows[0]);
}

/** Every ${entity.name}, the newest first. Runs at request time. */
export async function list${Plural}(): Promise<${Name}[]> {
  await io();
  const rows = await query(
    ${q(`select * from ${entity.plural} order by created_at desc, id`)},
  );
  return z.array(${Name}).parse(rows);
}
`;
}

function actionsFile(entity: Entity): string {
  const Name = pascal(entity.name);
  const signedIn = entity.access === "employee";
  const numbers = entity.fields
    .filter((f) => f.type === "number")
    .map((f) => f.name);
  return `${header(`${entity.name}.json`)}
"use server";

import { refresh } from "next/cache";

${signedIn ? 'import { requireUser } from "@/lib/auth";\n' : ""}import { create${Name}, ${Name}Input } from "@/lib/entities/${entity.name}";
import { fromForm, type EntityState } from "@/lib/entity-model";

/** Adds a ${entity.name} from the form; a refused field comes back by name. */
export async function add${Name}(
  _state: EntityState,
  form: FormData,
): Promise<EntityState> {
${signedIn ? '  await requireUser("agent");\n' : ""}  const input = ${Name}Input.safeParse(fromForm(form, ${q(numbers)}));
  if (!input.success) return { error: input.error.issues[0].message };
  try {
    await create${Name}(input.data);
  } catch (error) {
    console.error("add${Name}:", error);
    return { error: ${q(`WorkBot couldn't save the ${entity.name}. Try again.`)} };
  }
  refresh();
  return { saved: true };
}
`;
}

function typesFile(entity: Entity): string {
  const Name = pascal(entity.name);
  const { url } = places(entity);
  return `${header(`${entity.name}.json`)}
import { z } from "zod";

import { ${Name}, ${Name}Input } from "@/lib/entities/${entity.name}";

/** GET ${url}: every ${entity.name}, the newest first. */
export const GetResponse = z.object({ ${entity.plural}: z.array(${Name}) });
export type GetResponse = z.infer<typeof GetResponse>;

/** POST ${url}: a new ${entity.name}. */
export const PostRequest = ${Name}Input;
export type PostRequest = z.input<typeof PostRequest>;

/** POST ${url}: the ${entity.name} as stored. */
export const PostResponse = ${Name};
export type PostResponse = z.infer<typeof PostResponse>;

/** 400 for an invalid body or one that is not JSON, with one issue per problem. */
export const BadRequest = z.object({
  issues: z.array(
    z.object({
      code: z.string(),
      path: z.array(z.union([z.string(), z.number()])),
      message: z.string(),
    }),
  ),
});
export type BadRequest = z.infer<typeof BadRequest>;
`;
}

function routeFile(entity: Entity): string {
  const Name = pascal(entity.name);
  const Plural = pascal(entity.plural);
  const { api } = places(entity);
  const types = `@/${api.replace(/^src\//, "")}/types`;
  const signedIn = entity.access === "employee";
  const check = (role: string) =>
    signedIn
      ? `  const user = await authorized(request, "${role}");\n  if (user instanceof Response) return user;\n`
      : "";
  return `${header(`${entity.name}.json`)}
import {
  type BadRequest,
  type GetResponse,
  type PostResponse,
} from "${types}";
${signedIn ? 'import { authorized } from "@/lib/auth";\n' : ""}import { create${Name}, list${Plural}, ${Name}Input } from "@/lib/entities/${entity.name}";

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

export async function GET(${signedIn ? "request: Request" : ""}) {
${check("viewer")}  const body: GetResponse = { ${entity.plural}: await list${Plural}() };
  return Response.json(body);
}

export async function POST(request: Request) {
${check("agent")}  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return badRequest([
      { code: "invalid_json", path: [], message: "The body must be valid JSON." },
    ]);
  }

  const result = ${Name}Input.safeParse(input);
  if (!result.success) {
    return badRequest(
      result.error.issues.map(({ code, path, message }) => ({
        code,
        path: path.map((p) => (typeof p === "symbol" ? String(p) : p)),
        message,
      })),
    );
  }

  const body: PostResponse = await create${Name}(result.data);
  return Response.json(body, { status: 201 });
}
`;
}

/** A value a required field accepts, for the generated test. */
function sample(field: Field): unknown {
  if (field.type === "number") return 1;
  if (field.type === "choice") return field.options[0];
  return `Sample ${field.label}`.slice(0, field.max ?? 100);
}

/** The generated test runs as a signed-in user; src/lib/auth.test.ts checks that each route refuses without one. */
const STUB = `
vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);
`;

function testFile(entity: Entity): string {
  const { api, url } = places(entity);
  const route = `@/${api.replace(/^src\//, "")}`;
  const required = entity.fields.filter((f) => f.required);
  const body = Object.fromEntries(required.map((f) => [f.name, sample(f)]));
  const defaults = Object.fromEntries(
    entity.fields
      .filter((f) => !f.required && f.default !== undefined)
      .map((f) => [f.name, f.default]),
  );
  const nulls = Object.fromEntries(
    entity.fields.filter(optional).map((f) => [f.name, null]),
  );
  const signedIn = entity.access === "employee";
  const [first] = required;
  const { [first.name]: _, ...withoutFirst } = body;
  void _;
  return `${header(`${entity.name}.json`)}
import { beforeEach, describe, expect, it${signedIn ? ", vi" : ""} } from "vitest";

import { GET, POST } from "${route}/route";
import { BadRequest, GetResponse, PostResponse } from "${route}/types";
import { query } from "@/lib/db";
${signedIn ? STUB : ""}
const post = (body: string) =>
  POST(
    new Request("http://localhost${url}", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  );

beforeEach(async () => {
  await query("delete from ${entity.plural}");
});

describe("${url}", () => {
  it("POST creates a ${entity.name} from its required fields, with the defaults", async () => {
    const response = await post(JSON.stringify(${q(body)}));

    expect(response.status).toBe(201);
    expect(PostResponse.parse(await response.json())).toMatchObject(${q({ ...body, ...defaults, ...nulls })});
  });

  it("POST refuses a ${entity.name} without ${first.name}, naming it", async () => {
    const response = await post(JSON.stringify(${q(withoutFirst)}));

    expect(response.status).toBe(400);
    expect(BadRequest.parse(await response.json()).issues).toContainEqual(
      expect.objectContaining({ path: ["${first.name}"], message: ${q(`${first.label} is required.`)} }),
    );
  });

  it("POST refuses a body that is not JSON", async () => {
    const response = await post("{");

    expect(response.status).toBe(400);
    expect(BadRequest.parse(await response.json()).issues[0].code).toBe("invalid_json");
  });

  it("GET returns every ${entity.name}", async () => {
    await post(JSON.stringify(${q(body)}));

    const response = await GET(${signedIn ? `new Request("http://localhost${url}")` : ""});

    expect(response.status).toBe(200);
    expect(GetResponse.parse(await response.json()).${entity.plural}).toHaveLength(1);
  });
});
`;
}

function pageFile(entity: Entity): string {
  const Name = pascal(entity.name);
  const Plural = pascal(entity.plural);
  const admin = entity.access === "employee";
  const title = admin ? `${entity.label} · Admin` : entity.label;
  const description = `The ${entity.plural}, the newest first, and a form to add one.`;
  const cells = entity.fields
    .map((f) => `<TableCell>{row.${f.name} ?? "—"}</TableCell>`)
    .join("\n");
  const heads = entity.fields
    .map((f) => `<TableHead>${f.label}</TableHead>`)
    .join("\n");
  const body = `<h1 className="text-3xl font-bold tracking-tight">${entity.label}</h1>
      <p className="mt-2 text-sm text-muted-foreground">${description}</p>
      <div className="mt-6">
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading the ${entity.plural}…</p>}>
          <Rows />
        </Suspense>
      </div>
      ${admin ? '<Allowed role="agent">' : ""}<h2 className="mt-10 text-xl font-semibold">Add a ${entity.name}</h2>
      <div className="mt-4">
        <EntityForm fields={FIELDS} action={add${Name}} submitLabel="Add the ${entity.name}" />
      </div>${admin ? "</Allowed>" : ""}`;
  return `${header(`${entity.name}.json`)}
import type { Metadata } from "next";
import { Suspense } from "react";

import { EntityForm } from "@/components/entity-form";
${admin ? 'import { Allowed } from "@/components/signed-in";\n' : ""}${admin ? "" : 'import { SiteHeader } from "@/components/site-header";\n'}import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
${admin ? 'import { requireUser } from "@/lib/auth";\n' : ""}import { list${Plural} } from "@/lib/entities/${entity.name}";
import { add${Name} } from "@/lib/entities/${entity.name}-actions";
import type { Field } from "@/lib/entity-model";

const FIELDS: Field[] = ${q(entity.fields)};

export const metadata: Metadata = {
  title: ${q(title)},
  description: ${q(description)},
};

async function Rows() {
${admin ? '  await requireUser("viewer");\n' : ""}  const rows = await list${Plural}();
  if (rows.length === 0)
    return <p className="text-sm text-muted-foreground">No ${entity.plural} yet.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          ${heads}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            ${cells}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function ${Plural}Page() {
  return (
    ${
      admin
        ? `<>\n      ${body}\n    </>`
        : `<>\n      <SiteHeader />\n      <main className="mx-auto w-full max-w-5xl px-6 py-16">\n      ${body}\n      </main>\n    </>`
    }
  );
}
`;
}

/** Every file the descriptions ask for, by path, unformatted. */
export function generate(entities: readonly Entity[]): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entity of entities) {
    const { page, api } = places(entity);
    files[`src/lib/entities/${entity.name}.ts`] = moduleFile(entity);
    files[`src/lib/entities/${entity.name}-actions.ts`] = actionsFile(entity);
    files[`${api}/types.ts`] = typesFile(entity);
    files[`${api}/route.ts`] = routeFile(entity);
    files[`${api}/route.test.ts`] = testFile(entity);
    files[page] = pageFile(entity);
  }
  files["src/lib/entities/tables.ts"] = `${header("*.json")}
/**
 * The generated entities' tables, which src/lib/schema.ts runs after its own.
 * This file imports nothing: an entity's module imports the database, which
 * imports the schema, so the statements can't live in the module.
 */
export const ENTITY_TABLES: readonly string[] = [
${entities
  .flatMap(tables)
  .map((statement) => `  \`${statement.replace(/[`\\]|\$\{/g, "\\$&")}\`,`)
  .join("\n")}
];
`;
  files["src/lib/entities/pages.ts"] = `${header("*.json")}
/** The generated entities' pages, for the admin and the main navigation. */
export const ENTITY_PAGES: readonly {
  href: string;
  label: string;
  access: "employee" | "customer";
}[] = ${q(entities.map((e) => ({ href: places(e).href, label: e.label, access: e.access })))};
`;
  return files;
}
