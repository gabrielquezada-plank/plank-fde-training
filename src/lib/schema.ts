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
  // pgvector, for the knowledge base's embeddings. Neon has it; a local
  // Homebrew Postgres needs `brew install pgvector`.
  `create extension if not exists vector`,
  // The knowledge base, one row per ## section of a document. words is the
  // indexed form of the title, heading and text for word search; embedding is
  // voyage-3.5's 1024 numbers, set only when the index was built with an
  // embedder, and model says which one.
  `create table if not exists chunks (
    id text primary key,
    path text not null,
    section text not null,
    title text not null,
    heading text not null,
    anchor text not null,
    position int not null,
    text text not null,
    words tsvector generated always as (
      to_tsvector('english', title || ' ' || heading || ' ' || text)
    ) stored,
    embedding vector(1024),
    model text
  )`,
  `create index if not exists chunks_words_idx on chunks using gin (words)`,
  `create index if not exists chunks_path_idx on chunks (path)`,
  // The analyst's reports on a request, newest last; deleted with the
  // request. findings is the list of { text, source } the agents saved.
  `create table if not exists reports (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references requests (id) on delete cascade,
    report text not null,
    findings jsonb not null,
    dollars double precision not null,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists reports_request_idx
    on reports (request_id, created_at desc)`,
  // Recordings attached to a request, read frame by frame; deleted with the
  // request. Only the notes are kept: scenes is the list of { at, text } per
  // frame, and summary the timeline. The video itself is never stored.
  `create table if not exists recordings (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references requests (id) on delete cascade,
    name text not null,
    seconds double precision not null,
    scenes jsonb not null,
    summary text not null,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists recordings_request_idx
    on recordings (request_id, created_at desc)`,
  // Documents that filed a request: what WorkBot read and how sure it was.
  // data is the record; confidence the 0 to 1 score per field; review the
  // fields under the threshold, for a person to check.
  `create table if not exists documents (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references requests (id) on delete cascade,
    type text not null,
    name text not null,
    data jsonb not null,
    confidence jsonb not null,
    review jsonb not null,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists documents_request_idx
    on documents (request_id, created_at desc)`,
];
