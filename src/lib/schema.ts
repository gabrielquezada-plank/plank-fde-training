/**
 * The database schema, as statements that run in order on every start. Each
 * one is idempotent, so the list is safe against a new database or one that
 * already ran it. Never edit an earlier statement: a database that ran it
 * would not see the change. Add each change as a new statement at the end.
 */
export const SCHEMA: readonly string[] = [
  `create table if not exists requests (
    id uuid primary key default gen_random_uuid(),
    -- Insertion order, to break ties between requests filed in the same instant.
    seq bigint generated always as identity,
    title text not null,
    details text not null,
    team text not null,
    priority text not null default 'normal',
    status text not null default 'open',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists requests_newest_first_idx
    on requests (created_at desc, seq desc)`,
  `create table if not exists notes (
    id uuid primary key default gen_random_uuid(),
    title text not null,
    body text not null,
    created_at timestamptz not null default now()
  )`,
  // What WorkBot remembers about each visitor. The same sentence twice is one
  // memory, whatever its kind.
  `create table if not exists memories (
    id uuid primary key default gen_random_uuid(),
    visitor text not null,
    kind text not null,
    text text not null,
    created_at timestamptz not null default now(),
    unique (visitor, text)
  )`,
  // Paid requests per caller per hour, shared by every server instance.
  `create table if not exists rate_limits (
    key text not null,
    window_start timestamptz not null,
    count int not null,
    primary key (key, window_start)
  )`,
];
