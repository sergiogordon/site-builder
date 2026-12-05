// Single source of truth for the schema. Applied idempotently on first query
// in each server instance (CREATE ... IF NOT EXISTS), so there is no separate
// migration step to forget during the demo.
export const SCHEMA_SQL = `
create table if not exists tenants (
  id text primary key,
  slug text unique not null,
  business_name text not null,
  trade text not null,
  service_area text not null,
  phone text not null,
  email text,
  hours text,
  accent text not null default 'forest',
  org_id text not null,
  logo_url text,
  follow_up_minutes integer not null default 1440,
  created_at timestamptz not null default now(),
  launched_at timestamptz
);
create index if not exists tenants_org_idx on tenants(org_id);

create table if not exists domains (
  id text primary key,
  tenant_id text not null references tenants(id) on delete cascade,
  hostname text unique not null,
  kind text not null,
  verified boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists site_versions (
  id text primary key,
  tenant_id text not null references tenants(id) on delete cascade,
  content_json jsonb not null,
  status text not null,
  source text not null default 'manual',
  created_at timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists site_versions_tenant_idx on site_versions(tenant_id, status);

create table if not exists assets (
  id text primary key,
  tenant_id text not null references tenants(id) on delete cascade,
  blob_url text not null,
  kind text not null,
  created_at timestamptz not null default now()
);

create table if not exists quote_requests (
  id text primary key,
  tenant_id text not null references tenants(id) on delete cascade,
  name text not null,
  phone text not null,
  email text,
  service text,
  message text,
  status text not null default 'new',
  crm_status text not null default 'pending',
  workflow_run_id text,
  created_at timestamptz not null default now(),
  contacted_at timestamptz
);
create index if not exists quote_requests_tenant_idx on quote_requests(tenant_id, created_at desc);

create table if not exists lead_events (
  id bigserial primary key,
  quote_id text not null references quote_requests(id) on delete cascade,
  type text not null,
  detail text,
  at timestamptz not null default now()
);
create index if not exists lead_events_quote_idx on lead_events(quote_id, at);

create table if not exists outbox (
  id text primary key,
  tenant_id text not null references tenants(id) on delete cascade,
  quote_id text,
  kind text not null,
  to_addr text not null,
  subject text not null,
  body text not null,
  delivered_via text not null default 'inbox',
  created_at timestamptz not null default now(),
  unique (quote_id, kind)
);

create table if not exists ai_generations (
  id text primary key,
  org_id text not null,
  tenant_id text,
  model text,
  ok boolean not null,
  used_fallback_template boolean not null default false,
  input_tokens integer,
  output_tokens integer,
  ms integer,
  created_at timestamptz not null default now()
);

create table if not exists bot_blocks (
  id bigserial primary key,
  tenant_id text,
  reason text not null,
  at timestamptz not null default now()
);

alter table domains add column if not exists verify_token text;
alter table domains drop constraint if exists domains_hostname_key;
create unique index if not exists domains_tenant_host_idx on domains(tenant_id, hostname);
create unique index if not exists domains_verified_host_idx on domains(hostname) where verified;

alter table tenants add column if not exists labor_rate numeric not null default 0;
alter table tenants add column if not exists markup_pct numeric not null default 0;
alter table tenants add column if not exists supplier_name text;
alter table tenants add column if not exists instant_estimates boolean not null default true;
alter table tenants add column if not exists pricing_saved_at timestamptz;

alter table quote_requests add column if not exists token text;
alter table quote_requests add column if not exists address text;
alter table quote_requests add column if not exists estimate_status text not null default 'none';
alter table quote_requests add column if not exists estimate_sent_at timestamptz;
alter table quote_requests add column if not exists accepted_at timestamptz;
create unique index if not exists quote_requests_token_idx on quote_requests(token);

create table if not exists cost_items (
  id text primary key,
  tenant_id text not null references tenants(id) on delete cascade,
  sku text not null,
  name text not null,
  category text not null,
  unit text not null,
  unit_cost numeric not null default 0,
  labor_min numeric not null default 0,
  sort integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (tenant_id, sku)
);

create table if not exists media (
  id text primary key,
  tenant_id text not null references tenants(id) on delete cascade,
  quote_id text,
  kind text not null,
  url text,
  content_type text not null,
  data text,
  label text,
  bytes integer,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists media_quote_idx on media(quote_id, kind, sort);

create table if not exists estimates (
  quote_id text primary key references quote_requests(id) on delete cascade,
  tenant_id text not null references tenants(id) on delete cascade,
  draft jsonb,
  pricing jsonb,
  source text,
  model text,
  render_model text,
  ms integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table outbox add column if not exists delivered_at timestamptz;
-- Which allowance a model call counts against: 'draft' (site drafting) or 'estimate' (public leads).
alter table ai_generations add column if not exists feature text not null default 'draft';
-- Results of the preview-only pipeline self-test (app/api/admin/selftest).
create table if not exists diagnostics (id text primary key, result jsonb, created_at timestamptz not null default now());

-- The cost sheet as it was when the job was scoped, so pricing uses the same items.
alter table estimates add column if not exists sheet jsonb;

create table if not exists org_flags (
  org_id text primary key,
  crm_drill_until timestamptz
);

-- Atomic daily AI allowance: one row per (key, feature, UTC day), reserved before a model is called.
create table if not exists ai_quota (
  key text not null,
  feature text not null,
  day date not null,
  used integer not null default 0,
  primary key (key, feature, day)
);

-- Revision counters: a save carries the revision it was based on and is refused if it moved.
alter table tenants add column if not exists content_rev integer not null default 0;
alter table tenants add column if not exists cost_rev integer not null default 0;

-- One draft per tenant (keep the newest if older duplicates exist), so concurrent draft writers upsert instead of piling up.
delete from site_versions a using site_versions b where a.status = 'draft' and b.status = 'draft' and a.tenant_id = b.tenant_id and (a.created_at, a.id) < (b.created_at, b.id);
create unique index if not exists site_versions_one_draft_idx on site_versions(tenant_id) where status = 'draft';

-- Durable follow-up start: claimed before the workflow is started, retried until a run id is stored.
alter table quote_requests add column if not exists followup_claimed_at timestamptz;
`;
