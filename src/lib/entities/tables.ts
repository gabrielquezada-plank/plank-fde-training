// Generated from content/entities/*.json by pnpm generate. Don't edit.

/**
 * The generated entities' tables, which src/lib/schema.ts runs after its own.
 * This file imports nothing: an entity's module imports the database, which
 * imports the schema, so the statements can't live in the module.
 */
export const ENTITY_TABLES: readonly string[] = [
  `create table if not exists locations (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    city text not null,
    kind text not null,
    dock_doors double precision,
    notes text,
    created_at timestamptz not null default now()
  )`,
  `alter table locations add column if not exists name text`,
  `alter table locations add column if not exists city text`,
  `alter table locations add column if not exists kind text default 'warehouse'`,
  `alter table locations add column if not exists dock_doors double precision`,
  `alter table locations add column if not exists notes text`,
  `create table if not exists vendors (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    contact_email text,
    phone text,
    category text not null,
    payment_terms_days double precision not null,
    notes text,
    created_at timestamptz not null default now()
  )`,
  `alter table vendors add column if not exists name text`,
  `alter table vendors add column if not exists contact_email text`,
  `alter table vendors add column if not exists phone text`,
  `alter table vendors add column if not exists category text default 'supplies'`,
  `alter table vendors add column if not exists payment_terms_days double precision default 30`,
  `alter table vendors add column if not exists notes text`,
];
