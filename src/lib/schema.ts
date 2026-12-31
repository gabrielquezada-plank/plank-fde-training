import { ENTITY_TABLES } from "@/lib/entities/tables";

/**
 * The database schema, as statements that run in order on every start. Each
 * one is idempotent, so the list is safe against a new database or one that
 * already ran it. Never edit an earlier statement: a database that ran it
 * would not see the change. Add each change as a new statement at the end.
 * The generated entities' tables (content/entities/) come next, and the
 * statements that keep tenants apart last, so they cover every table.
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
  // The conversation an open hand-off came from (src/lib/handoff.ts).
  // handoff_last is the id of the newest message it holds.
  `alter table requests add column if not exists handoff text`,
  `alter table requests add column if not exists handoff_last text`,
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
  // How the file was sent to the model. Null for text, a web page, and a
  // document filed before this column.
  `alter table documents add column if not exists path text
    check (path in ('text', 'file'))`,
  // Documents on their way to becoming requests, one row per run of the
  // approval workflow. bytes is the file itself, read by each step that needs
  // it; the steps write their outcome here, so pages read the database, not
  // the engine. data, confidence and review fill in once extracted.
  `create table if not exists inbox (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    media_type text not null,
    bytes bytea not null,
    uploader text not null,
    status text not null default 'received' check (status in
      ('received', 'extracted', 'awaiting_review', 'stored', 'rejected',
       'expired', 'failed')),
    kind text,
    data jsonb,
    confidence jsonb,
    review jsonb,
    request_id uuid references requests (id) on delete set null,
    error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists inbox_status_idx on inbox (status, updated_at)`,
  // The outbox: messages a mail or chat integration would send. recipient is
  // a role, a team or an uploader; link is a path in WorkBot.
  `create table if not exists notifications (
    id uuid primary key default gen_random_uuid(),
    recipient text not null,
    message text not null,
    link text,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists notifications_created_idx
    on notifications (created_at desc, id desc)`,
  // One row per model call: whom it was for, what it was, which prompt
  // version, its tokens (cached is the input read from the prompt cache),
  // its price (null when the model has none), its latency and whether it
  // failed. Never the prompt or the reply. seq orders calls made within the
  // same millisecond.
  `create table if not exists traces (
    id uuid primary key default gen_random_uuid(),
    seq bigint generated always as identity,
    created_at timestamptz not null default now(),
    tenant text not null,
    name text not null,
    prompt text,
    model text not null,
    input integer not null,
    output integer not null,
    cached integer not null,
    dollars double precision,
    ms integer not null,
    ok boolean not null,
    error text
  )`,
  `create index if not exists traces_created_idx
    on traces (created_at desc, seq desc)`,
  // Versions of a prompt, each with a share of the traffic out of 100; the
  // shares of a prompt's versions add up to 100.
  `create table if not exists prompts (
    name text not null,
    version integer not null,
    text text not null,
    note text not null,
    share integer not null default 0 check (share between 0 and 100),
    created_at timestamptz not null default now(),
    primary key (name, version)
  )`,
  // The customer's tickets, copied from its ticketing system by sync.
  // Labels are JSONB, a list the vendor shapes. Day 28 reshapes it below.
  `create table if not exists tickets (
    id text primary key,
    source text not null,
    number integer not null,
    title text not null,
    body text not null,
    state text not null check (state in ('open', 'closed')),
    assignee text,
    labels jsonb not null default '[]',
    link text not null,
    updated_at timestamptz not null
  )`,
  `create index if not exists tickets_source_updated_idx
    on tickets (source, updated_at desc)`,
  // Each source's last pull: when, from which timestamp, and how many rows.
  `create table if not exists syncs (
    source text primary key,
    pulled_at timestamptz not null,
    since timestamptz,
    count integer not null
  )`,
  // One write to the ticketing system per kind and idempotency key, claimed
  // before the write and completed with what the vendor returned. created_at
  // is the first claim, claimed_at the latest attempt.
  `create table if not exists filings (
    key text not null,
    kind text not null check (kind in ('ticket', 'comment')),
    created_at timestamptz not null default now(),
    claimed_at timestamptz not null default now(),
    done_at timestamptz,
    number integer,
    link text
  )`,
  // A table made before created_at, keyed on key alone: the key is per kind.
  `alter table filings add column if not exists
    created_at timestamptz not null default now()`,
  `alter table filings drop constraint if exists filings_pkey`,
  `create unique index if not exists filings_kind_key_idx on filings (kind, key)`,
  // Day 28: tickets in one shape whatever their source. The id becomes
  // source#key, the provider's record is kept in raw, and what the rules
  // changed in applied.
  `alter table tickets add column if not exists key text`,
  `alter table tickets add column if not exists team text`,
  `alter table tickets add column if not exists raw jsonb`,
  `alter table tickets add column if not exists
    applied jsonb not null default '[]'`,
  // Once: rows keyed owner/repo#number move under their source, and the
  // number, now in the key, goes.
  `do $$ begin
    if exists (select 1 from information_schema.columns
               where table_name = 'tickets' and column_name = 'number') then
      -- A row already under its new id wins over its old copy.
      delete from tickets old where not starts_with(old.id, old.source || '#')
        and exists (select 1 from tickets new
                    where new.id = old.source || '#' || old.id);
      update tickets set key = id, id = source || '#' || id
        where not starts_with(id, source || '#');
      alter table tickets drop column number;
    end if;
  end $$`,
  // People and businesses in one shape: logins on tickets and the senders of
  // documents. The id is source#key, so the 2 never merge.
  `create table if not exists contacts (
    id text primary key,
    source text not null,
    key text not null,
    name text,
    email text,
    phone text,
    company text,
    raw jsonb,
    applied jsonb not null default '[]',
    updated_at timestamptz not null default now()
  )`,
  // How far behind each path left the copy. pull and webhook carry a lag in
  // seconds (a change's age when it landed); missed and gone are the rows a
  // full pull had to fix, with no lag. Seconds fit an integer for 68 years.
  `create table if not exists sync_log (
    id bigint generated always as identity primary key,
    path text not null check (path in ('pull', 'webhook', 'missed', 'gone')),
    ticket_id text not null,
    lag_seconds integer,
    at timestamptz not null default now()
  )`,
  `create index if not exists sync_log_at_idx on sync_log (at desc)`,
  // Reads of sources WorkBot doesn't copy, such as web pages, one row per
  // tenant and key, so one tenant never gets another's value.
  `create table if not exists cache (
    tenant text not null,
    key text not null,
    value text not null,
    fetched_at timestamptz not null,
    primary key (tenant, key)
  )`,
  // Every read and how it went, with the age of what it served in seconds.
  `create table if not exists cache_reads (
    id bigint generated always as identity primary key,
    outcome text not null check (outcome in ('hit', 'stale', 'miss')),
    age_seconds integer not null,
    at timestamptz not null default now()
  )`,
  `create index if not exists cache_reads_at_idx on cache_reads (at desc)`,
  // Day 30: a file goes once its window ends, and its row stays.
  `alter table inbox alter column bytes drop not null`,
  // Spreadsheets, a row per upload: the file, and what readSheet found in it
  // (src/lib/sheets.ts). The whole row goes once its window ends.
  `create table if not exists sheets (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    bytes bytea not null,
    columns jsonb not null,
    totals jsonb,
    row_count integer not null,
    created_at timestamptz not null default now()
  )`,
  // Each person's conversations, with every message marked by its channel
  // (src/lib/history.ts). The person is user:<id>, or else a browser's id.
  `create table if not exists conversations (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    id text not null,
    person text not null,
    messages jsonb not null default '[]',
    updated_at timestamptz not null default now(),
    primary key (tenant, id)
  )`,
  // A web reply while it is written (src/lib/resumable.ts), gone a second
  // after it ends. No body marks the end.
  `create table if not exists reply_parts (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    reply text not null,
    n int not null,
    conversation text not null,
    person text not null,
    body text,
    created_at timestamptz not null default now(),
    primary key (tenant, reply, n)
  )`,
  // Each sender on each channel (src/lib/channels.ts): the person behind it
  // and the conversation it continues, its own until a code links it.
  `create table if not exists channels (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    channel text not null check (channel in ('whatsapp', 'sms', 'slack')),
    address text not null,
    id uuid not null default gen_random_uuid(),
    person text not null,
    conversation text not null,
    linked_at timestamptz,
    wrote_at timestamptz not null default now(),
    opted_out boolean not null default false,
    primary key (tenant, channel, address)
  )`,
  // The code each person last asked for, as its hash.
  `create table if not exists link_codes (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    person text not null,
    hash text not null,
    conversation text not null,
    expires_at timestamptz not null,
    primary key (tenant, person)
  )`,
  // What phones sent, under Twilio's id for each message.
  `create table if not exists inbound (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    id text not null,
    channel text not null check (channel in ('whatsapp', 'sms')),
    address text not null,
    text text not null,
    received_at timestamptz not null default now(),
    primary key (tenant, id)
  )`,
  // The one reply each gets, and what became of it. rank orders the statuses
  // (src/lib/outbound.ts), so a late report never moves one back.
  `create table if not exists outbound (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    id uuid not null default gen_random_uuid(),
    reply_to text not null,
    channel text not null check (channel in ('whatsapp', 'sms')),
    address text not null,
    person text not null,
    body text not null,
    status text not null default 'queued',
    rank int not null default 0,
    sid text,
    error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (tenant, id),
    unique (tenant, reply_to)
  )`,
  // The runs that gave up (src/lib/dead-letters.ts), under the run's id. event
  // is what starts the work again: ids, not what a person wrote.
  `create table if not exists dead_letters (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    run_id text not null,
    source text not null,
    event jsonb not null,
    owner text,
    error text not null,
    created_at timestamptz not null default now(),
    sent_at timestamptz,
    sent_by text,
    primary key (tenant, run_id)
  )`,
  // What happened, for whoever acts on it (src/lib/events.ts). tx is the
  // transaction that wrote it: events are read in the order of tx, then id.
  `create table if not exists events (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    id bigint generated always as identity,
    tx xid8 not null default pg_current_xact_id(),
    topic text not null,
    version int not null,
    data jsonb not null,
    created_at timestamptz not null default now(),
    primary key (tenant, id)
  )`,
  `create index if not exists events_order_idx on events (tenant, tx, id)`,
  // The last event each consumer read, and how often the next one has failed.
  `create table if not exists event_offsets (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    consumer text not null,
    tx xid8 not null default '0',
    id bigint not null default 0,
    failures int not null default 0,
    updated_at timestamptz not null default now(),
    primary key (tenant, consumer)
  )`,
  // The event a notice came from, so reading it again makes no second one.
  `alter table notifications add column if not exists event bigint`,
  // What the Chat SDK keeps between requests (src/lib/chat-state.ts): the
  // threads it follows, its locks, queues and caches. No end means no expiry.
  `create table if not exists chat_state (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    key text not null,
    value jsonb not null,
    expires_at timestamptz,
    primary key (tenant, key)
  )`,
  ...ENTITY_TABLES,
  // Who may call. Keys and sessions are stored as hashes, so a copy of these
  // tables signs nobody in. The natural keys start with tenant, which the
  // policy's loop below would otherwise add too late for them.
  `create table if not exists users (
    id uuid primary key default gen_random_uuid(),
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    name text not null,
    kind text not null check (kind in ('person', 'service')),
    role text not null check (role in ('viewer', 'agent', 'admin')),
    created_at timestamptz not null default now(),
    unique (tenant, name)
  )`,
  `create table if not exists keys (
    id uuid primary key default gen_random_uuid(),
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    user_id uuid not null references users (id) on delete cascade,
    hash text not null,
    last4 text not null,
    created_at timestamptz not null default now(),
    last_used_at timestamptz,
    revoked_at timestamptz,
    unique (tenant, hash)
  )`,
  `create table if not exists sessions (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    hash text not null,
    key_id uuid not null references keys (id) on delete cascade,
    expires_at timestamptz not null,
    primary key (tenant, hash)
  )`,
  // One-time passes to the live calls (src/lib/realtime.ts), as hashes. Each
  // is bound to its session, by hash too, so access ends with the session.
  `create table if not exists realtime_tickets (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    hash text not null,
    session text not null,
    call uuid,
    expires_at timestamptz not null,
    primary key (tenant, hash)
  )`,
  // The tokens people connect, sealed by src/lib/secrets.ts: key names which
  // key sealed one, for a rotation.
  `create table if not exists credentials (
    tenant text not null default nullif(current_setting('app.tenant', true), ''),
    user_id uuid not null references users (id) on delete cascade,
    provider text not null,
    sealed text not null,
    key text not null,
    created_at timestamptz not null default now(),
    primary key (tenant, user_id, provider)
  )`,
  // Day 30: a tenant is a customer. The column that held who made a call, a
  // visitor or the terminal, becomes caller. The guard looks for caller, not
  // tenant: the next statements add a tenant column of their own.
  `do $$ declare t text; begin
    foreach t in array array['traces', 'cache'] loop
      if not exists (select 1 from pg_attribute
                     where attrelid = t::regclass and attname = 'caller') then
        execute format('alter table %I rename column tenant to caller', t);
      end if;
    end loop;
  end $$`,
  // The role the app queries as: it owns nothing and bypasses no policy.
  // Roles belong to the whole server, so another database may have made it.
  // The owner needs the membership to switch to it (src/lib/db.ts).
  `do $$ begin
    perform pg_advisory_xact_lock(hashtext('workbot.tenants'));
    if not exists (select 1 from pg_roles where rolname = 'workbot_app') then
      create role workbot_app nologin;
    end if;
    if not pg_has_role(current_user, 'workbot_app', 'usage') then
      grant workbot_app to current_user;
    end if;
  end $$`,
  // Every table without the policy, one added later included: a tenant
  // column that defaults to the connection's app.tenant, and a policy that
  // shows and takes only that tenant's rows, forced so that it binds the
  // table's owner too. Rows from before belong to the deployment that runs
  // this first. An empty app.tenant is no tenant: nothing equals null.
  `do $$ declare t regclass; begin
    perform pg_advisory_xact_lock(hashtext('workbot.tenants'));
    for t in select c.oid from pg_class c
      where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace
        and not exists (select 1 from pg_policy
                        where polrelid = c.oid and polname = 'tenant')
    loop
      execute format($sql$alter table %s add column if not exists tenant text
        not null default nullif(current_setting('app.tenant', true), '')$sql$, t);
      execute format('alter table %s enable row level security', t);
      execute format('alter table %s force row level security', t);
      execute format($sql$create policy tenant on %s using
        (tenant = nullif(current_setting('app.tenant', true), ''))$sql$, t);
      execute format('grant select, insert, update, delete on %s to workbot_app', t);
    end loop;
  end $$`,
  // The tenant joins every natural key: a row its policy hides would still
  // conflict. A new table's own key names tenant from the beginning. The
  // index of filings keeps its name, so the statement that made it stays done.
  `do $$ declare k record; begin
    perform pg_advisory_xact_lock(hashtext('workbot.tenants'));
    for k in select * from (values
      ('tickets', 'tickets_pkey', 'primary key (tenant, id)'),
      ('contacts', 'contacts_pkey', 'primary key (tenant, id)'),
      ('chunks', 'chunks_pkey', 'primary key (tenant, id)'),
      ('prompts', 'prompts_pkey', 'primary key (tenant, name, version)'),
      ('cache', 'cache_pkey', 'primary key (tenant, caller, key)'),
      ('syncs', 'syncs_pkey', 'primary key (tenant, source)'),
      ('rate_limits', 'rate_limits_pkey',
       'primary key (tenant, key, window_start)'),
      ('memories', 'memories_visitor_text_key',
       'unique (tenant, visitor, text)')
    ) as keys (tab, name, def)
    where not exists (select 1 from pg_constraint
      where conrelid = tab::regclass and conname = name
        and lower(pg_get_constraintdef(oid)) = def)
    loop
      execute format(
        'alter table %I drop constraint if exists %I, add constraint %I %s',
        k.tab, k.name, k.name, k.def);
    end loop;
    if pg_get_indexdef('filings_kind_key_idx'::regclass)
       not like '%(tenant, kind, key)' then
      drop index filings_kind_key_idx;
      create unique index filings_kind_key_idx on filings (tenant, kind, key);
    end if;
  end $$`,
  // One hand-off at a time for a conversation, held by the index and not by the
  // model. After the tenant column, which an older table gets above.
  `create unique index if not exists requests_handoff_idx
    on requests (tenant, handoff)`,
  `create unique index if not exists notifications_event_idx
    on notifications (tenant, event)`,
];

/**
 * Makes the rest of its transaction the app's, for the tenant in $1. Both
 * settings end with the transaction, so a pooled connection carries neither
 * to its next user.
 */
export const AS_APP =
  "select set_config('app.tenant', $1, true), set_config('role', 'workbot_app', true)";
